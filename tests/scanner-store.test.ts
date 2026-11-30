import Dexie from 'dexie';
import { ownedPrints } from '@/features/scanner/reference';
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
    expect(db.tables.map((t) => t.name).sort()).toEqual(['labels', 'meta', 'scanPhotos']);
    expect((await db.meta.toArray()).map((m) => m.key)).toEqual(['labelsDownloadedAt']);
    expect(await db.labels.count()).toBe(1);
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
