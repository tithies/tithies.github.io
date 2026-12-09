import Dexie from 'dexie';
import { ownedPrints } from '@/features/scanner/reference';
import { cutKey } from '@/features/scanner/scan-pictures';
import { clearScannerData, labelDrafts, labelsDownloadedAt, markLabelsDownloaded, saveLabelDraft, ScannerDB, scannerDb } from '@/features/scanner/store';

describe('scanner store', () => {
  beforeEach(async () => {
    await scannerDb.meta.clear();
    await scannerDb.labels.clear();
  });

  it('drops the reference set the developer page built (version 5), and keeps the rest', async () => {
    const name = 'tithies-scanner-upgrade-test';
    const old = new Dexie(name);
    old.version(4).stores({ refs: 'scryfallId, modelKey', meta: 'key', labels: 'file', scanPhotos: 'id, addedAt' });
    await old.table('refs').put({ scryfallId: 'p1', modelKey: 'm' });
    await old.table('meta').bulkPut([
      { key: 'noBack', value: ['x'] },
      { key: 'labelsDownloadedAt', value: 5 },
    ]);
    await old.table('labels').put({ file: 'a.jpg', size: 1, labels: { cards: [] }, updatedAt: 1 });
    old.close();
    const db = new ScannerDB(name);
    await db.open();
    expect(db.tables.map((t) => t.name).sort()).toEqual(['labels', 'meta', 'scanPhotos', 'scanPictures']);
    expect((await db.meta.toArray()).map((m) => m.key)).toEqual(['labelsDownloadedAt']);
    expect(await db.labels.count()).toBe(1);
    db.close();
    await Dexie.delete(name);
  });

  it('deletes the scan’s cards once marked "Not a card" (version 6), keeping the others and the highest number', async () => {
    const name = 'tithies-scanner-upgrade-test-6';
    const old = new Dexie(name);
    old.version(5).stores({ meta: 'key', labels: 'file', scanPhotos: 'id, addedAt' });
    const c = (n: number, edit?: object) => ({ n, quad: [], heightPx: 900, source: 'model', crop: new Blob(['c']), result: { candidates: [], margin: 0, turned: false }, ...(edit ? { edit } : {}) });
    await old.table('scanPhotos').bulkPut([
      { id: 'a', name: 'a.jpg', addedAt: 1, status: 'named', cards: [c(1), c(2, { removed: true, lang: 'fr' }), c(3, { lang: 'de' }), c(4, { removed: true })] },
      { id: 'b', name: 'b.jpg', addedAt: 2, status: 'queued', cards: [] },
    ]);
    old.close();
    const db = new ScannerDB(name);
    await db.open();
    const [a, b] = await db.scanPhotos.orderBy('addedAt').toArray();
    expect(a.cards.map((x) => [x.n, x.edit?.lang ?? null])).toEqual([
      [1, null],
      [3, 'de'],
    ]);
    expect(a.lastN).toBe(4);
    expect(b).toMatchObject({ cards: [], lastN: 0 });
    db.close();
    await Dexie.delete(name);
  });

  it('moves the scan’s pictures out of its photos’ rows (version 7): the files by photo id, the cut-outs by cutKey', async () => {
    const name = 'tithies-scanner-upgrade-test-7';
    const old = new Dexie(name);
    old.version(6).stores({ meta: 'key', labels: 'file', scanPhotos: 'id, addedAt' });
    const q = (x: number) => [{ x, y: 0 }, { x: x + 63, y: 0 }, { x: x + 63, y: 88 }, { x, y: 88 }];
    const c = (n: number, x: number) => ({ n, quad: q(x), heightPx: 900, source: 'model', crop: new Blob([`cut ${n}`]), result: { candidates: [], margin: 0, turned: false }, edit: { lang: 'fr' } });
    await old.table('scanPhotos').bulkPut([
      { id: 'a', name: 'a.jpg', blob: new Blob(['photo a']), addedAt: 1, status: 'named', cards: [c(1, 0), c(2, 100)], lastN: 3, detector: 'v5' },
      { id: 'b', name: 'b.jpg', blob: new Blob(['photo b']), addedAt: 2, status: 'queued', cards: [] },
    ]);
    old.close();
    const db = new ScannerDB(name);
    await db.open();
    const [a, b] = await db.scanPhotos.orderBy('addedAt').toArray();
    expect(a).not.toHaveProperty('blob');
    expect(a.cards.map((x) => [x.n, x.edit?.lang, 'crop' in x])).toEqual([
      [1, 'fr', false],
      [2, 'fr', false],
    ]);
    expect(a).toMatchObject({ lastN: 3, detector: 'v5', status: 'named' });
    expect(b).toMatchObject({ status: 'queued', cards: [] });
    const pics = await db.scanPictures.toArray();
    const text = Object.fromEntries(await Promise.all(pics.map(async (x) => [x.key, `${x.photo} ${await x.blob.text()}`])));
    expect(text).toEqual({ a: 'a photo a', b: 'b photo b', [cutKey('a', a.cards[0])]: 'a cut 1', [cutKey('a', a.cards[1])]: 'a cut 2' });
    db.close();
    await Dexie.delete(name);
  });

  it('keeps label drafts per photo, and Remove all data clears them', async () => {
    await saveLabelDraft('a.jpg', 10, { cards: [{ name: 'Opt', checked: true }] });
    await saveLabelDraft('a.jpg', 10, { cards: [{ name: 'Opt' }, { name: 'Island' }] });
    await markLabelsDownloaded(5);
    const drafts = await labelDrafts();
    expect(drafts.map((d) => [d.file, d.labels.cards.length])).toEqual([['a.jpg', 2]]);
    expect(await labelsDownloadedAt()).toBe(5);
    await clearScannerData();
    expect(await labelDrafts()).toEqual([]);
    expect(await labelsDownloadedAt()).toBe(0);
  });

  it('counts the faces of owned prints', () => {
    const entry = (id: string, faces: string[]) => ({ card: { scryfallId: id, name: faces.join(' // '), set: 's', setName: 'S', cn: '1', faces } }) as never;
    expect(ownedPrints([entry('a', ['A']), entry('b', ['B', 'C']), entry('b', ['B', 'C'])]).map((p) => [p.scryfallId, p.faces])).toEqual([
      ['a', 1],
      ['b', 2],
    ]);
  });
});
