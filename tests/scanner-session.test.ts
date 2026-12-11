import type { CardMatch, MethodResult } from '@/features/scanner/pipeline';
import { ALL_NEW, canConfirm, cardFinish, cardLang, cardStatus, choose, chosenPrint, confirmPick, isChosen, type ExportChoice, defaultFinish, doubtTwins, finishDoubt, searchLead, finishesOf, langPrintOf, langPrintWanted, moxfieldIdsToFind, nameDoubt, pickerPrints, printDoubt, reviewWhy, sameArtPrints, shownPrint, toExportItems, withLangPrint } from '@/features/scanner/scan-export';
import { scanCounts } from '@/features/scanner/scan-progress';
import { CHECK_NO_SEEN, CHECK_NO_YEARS, CHECK_VERSION, checkVersion, needsCheck, needsRefind, nextJob, REFIND_DROP, setMarksRecheck, shouldYield, takesNewOutline } from '@/features/scanner/scan-queue';
import type { MarksRead } from '@/features/scanner/protocol';
import { cutKey, thumbKey } from '@/features/scanner/scan-pictures';
import {
  addSessionPhotos,
  clearScannerSession,
  deleteSessionCard,
  failSessionPhoto,
  keepUnchanged,
  keptAsIs,
  markSessionSent,
  measureScannerSession,
  missedPictures,
  nameSessionPhoto,
  nextCardNumber,
  photoFile,
  prunePictures,
  putSessionCard,
  refindSessionPhoto,
  removeSessionPhoto,
  retrySessionPhoto,
  retrySessionPictures,
  saveSessionThumb,
  saveSessionPhoto,
  sessionPhotos,
  sessionPictures,
  updateSessionCard,
  type StoredCard,
  type StoredPhoto,
} from '@/features/scanner/scan-session';
import { scannerDb } from '@/features/scanner/store';

const quad = [
  { x: 0, y: 0 },
  { x: 63, y: 0 },
  { x: 63, y: 88 },
  { x: 0, y: 88 },
] as StoredCard['quad'];

/** An every-print index hit: same name and artwork groups decide the same-art candidates. */
const hit = (set: string, cn: string, score: number, more: Partial<CardMatch & { art: number; finishes: number; marks: number }> = {}): CardMatch =>
  ({ scryfallId: `${set}-${cn}`, name: 'Grenzo, Havoc Raiser', set, setName: set.toUpperCase(), cn, lang: 'en', score, art: 1, finishes: 3, ...more }) as CardMatch;

const result = (hits: CardMatch[], margin = 0.2): MethodResult => ({ candidates: hits.slice(0, 5), more: hits, margin, turned: false });

const card = (n: number, v: Partial<StoredCard> = {}): StoredCard => ({ n, quad, heightPx: 900, source: 'model', result: result([hit('m3c', '213', 0.86), hit('tdc', '216', 0.83)]), ...v });

const photo = (id: string, addedAt: number, v: Partial<StoredPhoto> = {}): StoredPhoto => ({ id, name: `${id}.jpg`, size: 3, type: 'image/jpeg', addedAt, width: 4000, height: 3000, status: 'named', cards: [], ...v });

describe('scanner session store', () => {
  beforeEach(() => clearScannerSession());

  it('keeps photos with their file and cut-outs, oldest first, and updates one card', async () => {
    const files = [new File(['one'], 'a.jpg', { type: 'image/jpeg' }), new File(['two!'], 'b.jpg', { type: 'image/jpeg' })];
    let k = 0;
    const added = await addSessionPhotos(files, 1000, () => `id${++k}`);
    expect(added.map((p) => [p.id, p.status, p.addedAt])).toEqual([
      ['id1', 'queued', 1000],
      ['id2', 'queued', 1001],
    ]);
    expect(await (await photoFile('id1'))!.text()).toBe('one');
    // Named: its cards, each with its cut-out apart.
    const named = await nameSessionPhoto('id2', { width: 4000, height: 3000, cards: [card(1), card(2)], detector: 'v5' }, new Map([[1, new Blob(['c1'])], [2, new Blob(['c2'])]]));
    expect(named).toMatchObject({ status: 'named', width: 4000, detector: 'v5' });
    const saved = await updateSessionCard('id2', 2, (c) => ({ ...c, edit: { lang: 'fr' } }));
    expect(saved?.cards.map((c) => c.edit?.lang)).toEqual([undefined, 'fr']);
    expect(await updateSessionCard('gone', 1, (c) => c)).toBeNull();
    const all = await sessionPhotos();
    expect(all.map((p) => p.name)).toEqual(['a.jpg', 'b.jpg']);
    const [c1, f2] = await sessionPictures([cutKey('id2', all[1].cards[0]), 'id2']);
    expect([await c1!.text(), await f2!.text()]).toEqual(['c1', 'two!']);
    // The photos' files and the cut-outs, plus an estimate for each card's and photo's data.
    expect(await measureScannerSession()).toEqual({ photos: 2, cards: 2, bytes: 3 + 4 + 2 + 2 + 2 * 2000 + 2 * 500 });
    // A card outlined by the user, then the cards sent.
    const two = (await sessionPhotos())[1];
    expect(nextCardNumber(two)).toBe(3);
    expect((await putSessionCard('id2', card(0, { source: 'user' }), new Blob(['u'])))?.n).toBe(3);
    expect(await (await sessionPictures([cutKey('id2', { n: 3, quad })]))[0]!.text()).toBe('u');
    // Named again from new corners: the card's corrections made meanwhile stay, and its cut-out is the new one.
    await updateSessionCard('id2', 2, (c) => ({ ...c, edit: { ...c.edit, finish: 'foil' } }));
    const q2 = [{ x: 2, y: 2 }, { x: 65, y: 2 }, { x: 65, y: 90 }, { x: 2, y: 90 }] as StoredCard['quad'];
    const again = await putSessionCard('id2', card(2, { heightPx: 1, quad: q2 }), new Blob(['c2 again']));
    expect(again?.photo.cards.find((c) => c.n === 2)).toMatchObject({ heightPx: 1, edit: { lang: 'fr', finish: 'foil' } });
    expect(await sessionPictures([cutKey('id2', { n: 2, quad })])).toEqual([undefined]);
    expect(await (await sessionPictures([cutKey('id2', { n: 2, quad: q2 })]))[0]!.text()).toBe('c2 again');
    const sent = await markSessionSent(['id2:1', 'id2:3', 'gone:1'], 77);
    expect(sent.map((p) => p.cards.map((c) => c.sentAt ?? null))).toEqual([[77, null, 77]]);
    // A photo removed while it was being named stays removed, without pictures.
    expect(await nameSessionPhoto('gone', { width: 1, height: 1, cards: [card(1)] }, new Map([[1, new Blob(['x'])]]))).toBeNull();
    expect(await scannerDb.scanPhotos.get('gone')).toBeUndefined();
    expect(await scannerDb.scanPictures.where('photo').equals('gone').count()).toBe(0);
    await removeSessionPhoto('id1');
    expect((await sessionPhotos()).map((p) => p.id)).toEqual(['id2']);
    expect(await scannerDb.scanPictures.where('photo').equals('id1').count()).toBe(0);
    expect(await scannerDb.scanPictures.where('photo').equals('id2').count()).toBe(4);
    await clearScannerSession();
    expect([await scannerDb.scanPhotos.count(), await scannerDb.scanPictures.count()]).toEqual([0, 0]);
  });

  it('marks the cards that missed their pictures to be read again, until their next check', async () => {
    const noPictures = { ms: 1, times: {}, v: CHECK_VERSION, print: { pick: 0, how: 'no pictures' as const } };
    const missed = card(1, { check: noPictures });
    const checked = card(2, { check: { ...noPictures, print: { pick: 0, how: 'checked: kept' as const } } });
    const sent = card(3, { check: noPictures, sentAt: 5 });
    const corrected = card(4, { check: noPictures, edit: { print: hit('tdc', '216', 0.83) } });
    expect([missed, checked, sent, corrected].map(missedPictures)).toEqual([true, false, false, false]);
    await saveSessionPhoto(photo('p', 1, { cards: [missed, checked, sent, corrected] }));
    // A photo that couldn't be scanned isn't read: its cards stay.
    await saveSessionPhoto(photo('f', 2, { status: 'failed', cards: [card(1, { check: noPictures })] }));
    await saveSessionPhoto(photo('q', 3, { cards: [checked] }));
    const changed = await retrySessionPictures();
    expect(changed.map((p) => p.id)).toEqual(['p']);
    expect(changed[0].cards.map((c) => c.check?.retry ?? null)).toEqual([true, null, null, null]);
    expect(changed[0].cards.map(needsCheck)).toEqual([true, false, false, false]);
    expect(nextJob(changed, { check: true })).toEqual({ kind: 'check', photos: [{ photoId: 'p', cards: [1] }] });
    expect(cardStatus(changed[0].cards[0], { checking: true })).toBe('pending');
    // Marked already: nothing more to change.
    expect(await retrySessionPictures()).toEqual([]);
    // Corrected while waiting: its check stays as it is.
    const fixed = await updateSessionCard('p', 1, (c) => ({ ...c, edit: { finish: 'foil' } }));
    expect(needsCheck(fixed!.cards[0])).toBe(false);
    // Its next check replaces the mark.
    const read = await updateSessionCard('p', 1, ({ edit: _edit, ...c }) => ({ ...c, check: { ...noPictures, print: { pick: 1, how: 'checked' } } }));
    expect(read!.cards[0].check).not.toHaveProperty('retry');
    expect(needsCheck(read!.cards[0])).toBe(false);
  });

  it('fails a photo and queues it again, keeping what else it has', async () => {
    await addSessionPhotos([new File(['f'], 'f.jpg')], 1, () => 'f');
    await scannerDb.scanPhotos.update('f', { thumb: true });
    expect(await failSessionPhoto('f', 'no luck')).toMatchObject({ status: 'failed', error: 'no luck', thumb: true });
    const again = await retrySessionPhoto('f');
    expect(again).toMatchObject({ status: 'queued', thumb: true });
    expect(again).not.toHaveProperty('error');
    expect(await failSessionPhoto('gone', 'x')).toBeNull();
  });

  it('deletes a card for good: the others keep their numbers, and its number isn’t given again', async () => {
    await saveSessionPhoto(photo('p', 1, { status: 'queued' }));
    await nameSessionPhoto('p', { width: 1, height: 1, cards: [card(1), card(2), card(3)] }, new Map([1, 2, 3].map((n) => [n, new Blob([`c${n}`])])));
    const left = await deleteSessionCard('p', 3);
    expect(left?.cards.map((c) => c.n)).toEqual([1, 2]);
    expect(left?.lastN).toBe(3);
    expect(nextCardNumber(left!)).toBe(4);
    // Its cut-out goes with it.
    expect((await sessionPictures([1, 2, 3].map((n) => cutKey('p', { n, quad })))).map((b) => !!b)).toEqual([true, true, false]);
    // A missed card added after it takes the next number.
    expect((await putSessionCard('p', card(0, { source: 'user' }), new Blob(['u'])))?.n).toBe(4);
    // A deleted card being named again (its outline moved) stays deleted, without a cut-out.
    await deleteSessionCard('p', 1);
    expect(await putSessionCard('p', card(1, { heightPx: 5 }), new Blob(['x']))).toBeNull();
    expect(await sessionPictures([cutKey('p', { n: 1, quad })])).toEqual([undefined]);
    expect((await sessionPhotos())[0].cards.map((c) => c.n)).toEqual([2, 4]);
    expect(await deleteSessionCard('gone', 1)).toBeNull();
    // Photos saved before the delete existed have no lastN: their cards' numbers count.
    expect(nextCardNumber(photo('old', 1, { cards: [card(1), card(5)] }))).toBe(6);
  });

  it('keeps a photo’s thumbnail and marks the photo, kept by its later changes; none for a photo removed', async () => {
    await addSessionPhotos([new File(['f'], 'f.jpg')], 1, () => 'f');
    expect(await saveSessionThumb('f', new Blob(['small']))).toMatchObject({ id: 'f', thumb: true });
    expect(await (await sessionPictures([thumbKey('f')]))[0]!.text()).toBe('small');
    // Named after it: still marked, its thumbnail kept.
    const named = await nameSessionPhoto('f', { width: 1, height: 1, cards: [card(1)] }, new Map([[1, new Blob(['c'])]]));
    expect(named?.thumb).toBe(true);
    expect(await sessionPictures([thumbKey('f')])).not.toEqual([undefined]);
    expect(await saveSessionThumb('gone', new Blob(['x']))).toBeNull();
    expect(await sessionPictures([thumbKey('gone')])).toEqual([undefined]);
    await removeSessionPhoto('f');
    expect(await scannerDb.scanPictures.count()).toBe(0);
  });

  it('deletes the pictures nothing has any more, and only those', async () => {
    await addSessionPhotos([new File(['f'], 'f.jpg')], 1, () => 'f');
    await nameSessionPhoto('f', { width: 1, height: 1, cards: [card(1)] }, new Map([[1, new Blob(['c'])]]));
    await scannerDb.scanPictures.bulkPut([
      { key: thumbKey('f'), photo: 'f', blob: new Blob(['t']) },
      { key: cutKey('f', { n: 9, quad }), photo: 'f', blob: new Blob(['old']) },
      { key: 'lost', photo: 'lost', blob: new Blob(['l']) },
    ]);
    expect(await prunePictures()).toBe(2);
    expect(((await scannerDb.scanPictures.toCollection().primaryKeys()) as string[]).sort()).toEqual([cutKey('f', { n: 1, quad }), 'f', thumbKey('f')].sort());
    expect(await prunePictures()).toBe(0);
  });

  it('keeps the page’s cards that a card change read back from storage left as they were', async () => {
    const page = photo('p', 1, { cards: [card(1), card(2), card(3)] });
    await saveSessionPhoto(page);
    // Read back as stored: every card a new object, with new Blobs.
    const saved = (await updateSessionCard('p', 2, (c) => ({ ...c, edit: { lang: 'de' } })))!;
    expect(saved.cards[0]).not.toBe(page.cards[0]);
    const kept = keepUnchanged(page, saved);
    expect(kept).not.toBe(page);
    expect(kept.cards[0]).toBe(page.cards[0]);
    expect(kept.cards[2]).toBe(page.cards[2]);
    expect(kept.cards[1]).toBe(saved.cards[1]);
    expect(kept.cards[1].edit?.lang).toBe('de');
    // Nothing changed: the same photo.
    expect(keepUnchanged(kept, (await sessionPhotos())[0])).toBe(kept);
    // A card's corners, a deleted card, the photo's own fields: changed.
    const moved = { ...kept, cards: kept.cards.map((c) => (c.n === 3 ? { ...c, quad: [...c.quad.slice(1), c.quad[0]] as StoredCard['quad'] } : c)) };
    expect(keepUnchanged(kept, moved).cards[2]).toBe(moved.cards[2]);
    expect(keepUnchanged(kept, { ...kept, cards: kept.cards.slice(0, 2) }).cards).toHaveLength(2);
    const sent = keepUnchanged(kept, { ...kept, status: 'failed' });
    expect(sent).not.toBe(kept);
    expect(sent.status).toBe('failed');
    expect(sent.cards[0]).toBe(kept.cards[0]);
    expect(keepUnchanged(undefined, saved)).toBe(saved);
  });
});

describe('scanner job order', () => {
  it('names every waiting photo first, then checks the photos in the order they were added', () => {
    const checked = card(1, { check: { ms: 1, times: {} } });
    const photos = [photo('b', 2, { cards: [card(1), checked] }), photo('a', 1, { cards: [checked] }), photo('c', 3, { status: 'queued' })];
    expect(nextJob(photos, { check: true })).toEqual({ kind: 'name', photoId: 'c' });
    expect(shouldYield(photos)).toBe(true);
    const named = photos.map((p) => ({ ...p, status: 'named' as const }));
    expect(nextJob(named, { check: true })).toEqual({ kind: 'check', photos: [{ photoId: 'b', cards: [1] }] });
    const two = [photo('b', 2, { status: 'named', cards: [card(1), card(2)] }), photo('a', 1, { status: 'named', cards: [card(3)] })];
    expect(nextJob(two, { check: true })).toEqual({ kind: 'check', photos: [{ photoId: 'a', cards: [3] }, { photoId: 'b', cards: [1, 2] }] });
    expect(nextJob(named, { check: false })).toBeNull();
    expect(shouldYield(named)).toBe(false);
  });

  it('finds the cards of photos found with an older detector again once, after naming and before the checks', () => {
    const checked = card(1, { check: { ms: 1, times: {} } });
    const old = photo('a', 1, { status: 'named', cards: [checked] });
    const now = photo('b', 2, { status: 'named', cards: [card(1)], detector: 'v4' });
    expect(nextJob([old, now], { check: true, detector: 'v4' })).toEqual({ kind: 'refind', photoId: 'a' });
    // Waiting photos are named first; without a known detector nothing is found again.
    expect(nextJob([old, photo('c', 3, { status: 'queued' })], { check: true, detector: 'v4' })).toEqual({ kind: 'name', photoId: 'c' });
    expect(nextJob([old, now], { check: true })).toEqual({ kind: 'check', photos: [{ photoId: 'b', cards: [1] }] });
    // A photo whose cards are all the user's (corrected, moved, drawn or sent): nothing to find again.
    const theirs = photo('d', 4, { status: 'named', cards: [card(1, { edit: { outline: true } }), card(2, { sentAt: 5 }), card(3, { source: 'user' }), card(4, { edit: { finish: 'foil' } })] });
    expect(needsRefind(theirs, 'v4')).toBe(false);
    expect(needsRefind(old, 'v4')).toBe(true);
    expect(needsRefind({ ...old, detector: 'v4' }, 'v4')).toBe(false);
  });

  it('marks a card whose corners the user moved as theirs', async () => {
    await saveSessionPhoto(photo('m', 1, { status: 'named', cards: [card(1, { edit: { lang: 'fr' } })] }));
    const moved = await putSessionCard('m', { n: 1, quad, heightPx: 900, source: 'model', result: card(1).result }, new Blob(['m']), { outline: true });
    expect(moved?.photo.cards[0].edit).toEqual({ lang: 'fr', outline: true });
    expect(cardStatus(moved!.photo.cards[0])).toBe('user');
    const named = await putSessionCard('m', { n: 1, quad, heightPx: 900, source: 'model', result: card(1).result }, new Blob(['m']));
    expect(named?.photo.cards[0].edit).toEqual({ lang: 'fr', outline: true });
  });

  it('gives the refound outlines only to cards still as they were, and marks the photo', async () => {
    const q2 = [{ x: 1, y: 1 }, { x: 101, y: 1 }, { x: 101, y: 141 }, { x: 1, y: 141 }] as StoredCard['quad'];
    await saveSessionPhoto(photo('r', 1, { status: 'queued' }));
    await nameSessionPhoto('r', { width: 1, height: 1, cards: [card(1, { check: { ms: 1, times: {} } }), card(2, { edit: { outline: true } }), card(3)] }, new Map([1, 2, 3].map((n) => [n, new Blob([`c${n}`])])));
    const refound = { quad: q2, heightPx: 140, crop: new Blob(['n'], { type: 'image/webp' }), result: card(1).result };
    // Card 3 moved meanwhile (its outline isn't the one found again from).
    await updateSessionCard('r', 3, (c) => ({ ...c, quad: q2 }));
    const saved = await refindSessionPhoto('r', 'v4', new Map([[1, { from: quad, card: refound }], [2, { from: quad, card: refound }], [3, { from: quad, card: refound }]]));
    expect(saved?.detector).toBe('v4');
    expect(saved?.cards[0]).toMatchObject({ quad: q2, heightPx: 140 });
    expect(saved?.cards[0].check).toBeUndefined();
    expect(saved?.cards[1].quad).toEqual(quad);
    expect(keptAsIs(saved!.cards[1])).toBe(true);
    expect(saved?.cards[2].heightPx).toBe(900);
    // Card 1's cut-out is the new one; card 2 keeps its own.
    const [old1, new1, kept2] = await sessionPictures([cutKey('r', { n: 1, quad }), cutKey('r', { n: 1, quad: q2 }), cutKey('r', { n: 2, quad })]);
    expect([old1, await new1!.text(), await kept2!.text()]).toEqual([undefined, 'n', 'c2']);
  });

  it('checks only cards not checked yet that have the index top 20', () => {
    expect(needsCheck(card(1))).toBe(true);
    expect(needsCheck(card(1, { result: { candidates: [hit('m3c', '213', 0.9)], margin: 0.2, turned: false } }))).toBe(false);
    expect(nextJob([photo('f', 1, { status: 'failed', cards: [card(1)] })], { check: true })).toBeNull();
  });

  it('reads the cards checked before the marks model again once, unless corrected or sent', () => {
    const before = card(1, { check: { ms: 1, times: {} } });
    const tried = card(2, { check: { ms: 1, times: {}, v: CHECK_VERSION, marks: null } });
    const corrected = card(3, { check: { ms: 1, times: {} }, edit: { finish: 'foil' } });
    const sent = card(4, { check: { ms: 1, times: {} }, sentAt: 5 });
    const photos = [photo('p', 1, { cards: [before, tried, corrected, sent] })];
    try {
      // Without the marks model: nothing to read again.
      setMarksRecheck(false);
      expect(nextJob(photos, { check: true })).toBeNull();
      expect(scanCounts(photos, true).checked).toBe(4);
      setMarksRecheck(true);
      expect([before, tried, corrected, sent].map(needsCheck)).toEqual([true, false, false, false]);
      expect(nextJob(photos, { check: true })).toEqual({ kind: 'check', photos: [{ photoId: 'p', cards: [1] }] });
      // It counts as read once read again (the progress moves), and shows as being checked meanwhile.
      expect(scanCounts(photos, true)).toMatchObject({ checked: 3, toCheck: 1 });
      expect(cardStatus(before, { checking: true })).toBe('pending');
    } finally {
      setMarksRecheck(false);
    }
  });

  it('reads the cards checked before the prints had years again once, when they have', () => {
    const marked = card(1, { check: { ms: 1, times: {}, v: CHECK_NO_YEARS, marks: null } });
    const dated = card(2, { check: { ms: 1, times: {}, v: CHECK_VERSION, marks: null } });
    const sent = card(3, { check: { ms: 1, times: {}, v: CHECK_NO_YEARS, marks: null }, sentAt: 5 });
    try {
      // The prints file has no years yet: a check without them stays.
      setMarksRecheck(true, false);
      expect([marked, dated, sent].map(needsCheck)).toEqual([false, false, false]);
      setMarksRecheck(true, true);
      expect([marked, dated, sent].map(needsCheck)).toEqual([true, false, false]);
      // Without the marks model, no check is read again.
      setMarksRecheck(false, true);
      expect([marked, dated, sent].map(needsCheck)).toEqual([false, false, false]);
    } finally {
      setMarksRecheck(false);
    }
  });

  it('reads the cards checked with an older marks model again once (v1 when v2 is installed, v2 when v3 is)', () => {
    const v1 = card(1, { check: { ms: 1, times: {}, v: CHECK_NO_SEEN, marks: null } });
    const v2 = card(2, { check: { ms: 1, times: {}, v: CHECK_VERSION, marks: null } });
    const fixed = card(3, { check: { ms: 1, times: {}, v: CHECK_NO_SEEN, marks: null }, edit: { finish: 'foil' } });
    try {
      setMarksRecheck(true, true, 1);
      expect([v1, v2, fixed].map(needsCheck)).toEqual([false, false, false]);
      setMarksRecheck(true, true, 2);
      expect([v1, v2, fixed].map(needsCheck)).toEqual([true, false, false]);
      // Marks v3: the v2 checks are read again once too.
      setMarksRecheck(true, true, 3);
      expect([v1, v2, fixed].map(needsCheck)).toEqual([true, true, false]);
      expect(checkVersion(true, 2)).toBe(CHECK_VERSION);
      expect(checkVersion(true, 1)).toBe(CHECK_NO_SEEN);
      expect(checkVersion(true, 3)).toBe(6);
      expect(checkVersion(true, 0)).toBe(CHECK_NO_SEEN);
      expect(checkVersion(false, 3)).toBe(CHECK_NO_YEARS);
    } finally {
      setMarksRecheck(false);
    }
  });
});

describe('scanned cards as a list', () => {
  it('takes the user’s print, else the check’s pick, else the search’s best', () => {
    const c = card(1);
    expect(chosenPrint(c)?.set).toBe('m3c');
    const checked = card(1, { check: { print: { pick: 1, how: 'read' }, ms: 1, times: {} } });
    expect(chosenPrint(checked)?.set).toBe('tdc');
    expect(chosenPrint({ ...checked, edit: { print: hit('otc', '168', 0.8) } })?.set).toBe('otc');
  });

  it('reads finishes from the index bitmask, non-foil first', () => {
    expect(finishesOf(hit('a', '1', 1, { finishes: 3 }))).toEqual(['nonFoil', 'foil']);
    expect(defaultFinish(hit('a', '1', 1, { finishes: 2 }))).toBe('foil');
    expect(defaultFinish(hit('a', '1', 1, { finishes: 4 }))).toBe('etched');
    expect(finishesOf(undefined)).toEqual(['nonFoil', 'foil', 'etched']);
    // A finish the chosen print doesn't exist in falls back to its default.
    expect(cardFinish(card(1, { edit: { finish: 'etched' } }))).toBe('nonFoil');
    expect(cardFinish(card(1, { edit: { finish: 'foil' } }))).toBe('foil');
  });

  it('“That’s right” keeps the card and print shown, its finish too: the card turns blue', () => {
    // To review: the print of the check (TDC #216) is kept, with the finish its marks give.
    const c = card(1, { check: { print: { pick: 1, how: 'unsure' }, ms: 1, times: {} } });
    expect(cardStatus(c)).toBe('review');
    expect(canConfirm(c, cardStatus(c))).toBe(true);
    const kept = confirmPick(c);
    expect(kept.edit).toEqual({ print: c.result.more![1], finish: 'nonFoil' });
    expect(chosenPrint(kept)).toBe(chosenPrint(c));
    expect(cardStatus(kept)).toBe('user');
    // A language the user set stays.
    expect(confirmPick(card(1, { edit: { lang: 'fr' } })).edit).toMatchObject({ lang: 'fr', print: c.result.more![0] });
    // Not offered on a sure card, nor one with nothing to keep.
    const sure = card(1, { check: { print: { pick: 1, how: 'read' }, ms: 1, times: {} } });
    expect(canConfirm(sure, cardStatus(sure))).toBe(false);
    const none = card(1, { result: result([]) });
    expect(canConfirm(none, 'unknown')).toBe(false);
    expect(confirmPick(none)).toBe(none);
  });

  it('takes the user’s language, else the one read, else English', () => {
    expect(cardLang(card(1))).toBe('en');
    expect(cardLang(card(1, { check: { language: { lang: 'ja', how: 'script' }, ms: 1, times: {} } }))).toBe('ja');
    expect(cardLang(card(1, { edit: { lang: 'fr' }, check: { language: { lang: 'ja', how: 'script' }, ms: 1, times: {} } }))).toBe('fr');
  });

  it('is sure when the name is sure and the print decided', () => {
    expect(cardStatus(card(1))).toBe('review');
    // While the scan reads its cards, one still to check is pending (not "to review").
    expect(cardStatus(card(1), { checking: true })).toBe('pending');
    expect(cardStatus(card(1, { check: { print: { pick: 1, how: 'read' }, ms: 1, times: {} } }), { checking: true })).toBe('sure');
    expect(cardStatus(card(1, { edit: { lang: 'fr' } }), { checking: true })).toBe('user');
    expect(cardStatus(card(1, { check: { print: { pick: 1, how: 'read' }, ms: 1, times: {} } }))).toBe('sure');
    expect(cardStatus(card(1, { check: { print: { pick: 0, how: 'unsure' }, ms: 1, times: {} } }))).toBe('review');
    // The picture check alone (agreeing with the search or not) makes a print sure only from a 0.30 lead (0.40 until 2026-12-10).
    expect(cardStatus(card(1, { check: { print: { pick: 0, how: 'checked: kept', margin: 0.002 }, ms: 1, times: {} } }))).toBe('review');
    expect(cardStatus(card(1, { check: { print: { pick: 1, how: 'checked', margin: 0.25 }, ms: 1, times: {} } }))).toBe('review');
    expect(cardStatus(card(1, { check: { print: { pick: 1, how: 'checked', margin: 0.32 }, ms: 1, times: {} } }))).toBe('sure');
    expect(cardStatus(card(1, { check: { print: { pick: 1, how: 'checked', margin: 0.6 }, ms: 1, times: {} } }))).toBe('sure');
    expect(cardStatus(card(1, { result: result([hit('m3c', '213', 0.86), hit('otc', '168', 0.8, { art: 2 })]) }))).toBe('sure');
    expect(cardStatus(card(1, { result: result([hit('m3c', '213', 0.45)]) }))).toBe('review');
    expect(cardStatus(card(1, { result: result([hit('m3c', '213', 0.2)]) }))).toBe('unknown');
    expect(cardStatus(card(1, { edit: { lang: 'de' } }))).toBe('user');
    // Many reprints: the top 5 all have the card's name; the lead is taken to the first other name of the top 20.
    const reprints = [0.864, 0.864, 0.853, 0.846, 0.827].map((s, i) => hit('s' + i, String(i), s, { art: 9 }));
    const many = (other: number) => ({ candidates: reprints, more: [...reprints, hit('x', '1', other, { name: 'Other card', art: 3 })], margin: 0.037, turned: false });
    expect(cardStatus(card(1, { result: many(0.5), check: { print: { pick: 0, how: 'read' }, ms: 1, times: {} } }))).toBe('sure');
    expect(cardStatus(card(1, { result: many(0.82), check: { print: { pick: 0, how: 'read' }, ms: 1, times: {} } }))).toBe('review');
  });

  it('trusts the bottom line, not the picture alone, nor twins or a small card’s reading', () => {
    const decided = (pick: number, how: 'checked' | 'checked: kept' | 'read' | 'read + checked', v: Partial<StoredCard> = {}, margin = 0.2) => ({ check: { print: { pick, how, margin }, ms: 1, times: {} }, ...v });
    expect(printDoubt(card(1, decided(1, 'checked')))).toBe('picture');
    expect(printDoubt(card(1, decided(0, 'checked: kept')))).toBe('picture');
    // From a big lead the frames really differ (The List's reprint of an old card): the picture decides.
    expect(printDoubt(card(1, decided(1, 'checked', {}, 0.45)))).toBe(null);
    expect(printDoubt(card(1, decided(1, 'read')))).toBe(null);
    expect(cardStatus(card(1, decided(1, 'read')))).toBe('sure');
    // A promo-stamped print shows its set's collector line ("DSK 32"), and The List's print the original's ("JMP 7"):
    // the bottom line leaves both, and the picture can't tell them apart.
    const promo = result([hit('dsk', '32', 0.86), hit('pdsk', '32p', 0.85), hit('fdn', '9', 0.8)]);
    expect(printDoubt(card(1, { result: promo, ...decided(0, 'read + checked') }))).toBe('twin');
    const list = result([hit('plst', 'JMP-7', 0.86), hit('jmp', '7', 0.85)]);
    expect(printDoubt(card(1, { result: list, ...decided(1, 'read + checked') }))).toBe('twin');
    // Read, then compared between prints with different collector lines: sure.
    expect(printDoubt(card(1, { result: result([hit('m3c', '213', 0.86), hit('tdc', '216', 0.83), hit('otc', '7', 0.8)]), ...decided(1, 'read + checked') }))).toBe(null);
    // A small card's reading.
    expect(printDoubt(card(1, { heightPx: 320, ...decided(1, 'read') }))).toBe('small');
  });

  it('tells twins apart by their marks, and asks when a mark matches none of the prints', () => {
    const check = (print: NonNullable<NonNullable<StoredCard['check']>['print']>) => ({ check: { print, ms: 1, times: {} } });
    const promo = result([hit('dsk', '32', 0.86, { marks: 32 }), hit('pdsk', '32p', 0.85, { marks: 33 }), hit('fdn', '9', 0.8)]);
    // The stamp seen: the promo pack's print, sure.
    expect(printDoubt(card(1, { result: promo, ...check({ pick: 1, how: 'read + marked', kept: [1], marks: ['stamp seen'] }) }))).toBe(null);
    expect(cardStatus(card(1, { result: promo, ...check({ pick: 1, how: 'read + marked', kept: [1], marks: ['stamp seen'] }) }))).toBe('sure');
    // Nothing seen to tell the twins apart: the picture alone can't, whatever its lead.
    expect(printDoubt(card(1, { result: promo, ...check({ pick: 1, how: 'read + checked', margin: 0.6, kept: [0, 1] }) }))).toBe('twin');
    // The marks left prints with other collector lines: the picture decides from a big lead only.
    const frames = result([hit('jmp', '7', 0.86, { marks: 32 }), hit('plst', 'JMP-7', 0.85, { marks: 36 }), hit('j25', '9', 0.84, { marks: 32 })]);
    expect(printDoubt(card(1, { result: frames, ...check({ pick: 2, how: 'marked + checked', margin: 0.5, kept: [0, 2], marks: ['no list'] }) }))).toBe(null);
    expect(printDoubt(card(1, { result: frames, ...check({ pick: 2, how: 'marked + checked', margin: 0.2, kept: [0, 2], marks: ['no list'] }) }))).toBe('picture');
    // A mark contradicting every print left (it was ignored).
    expect(printDoubt(card(1, { result: promo, ...check({ pick: 0, how: 'read + checked', margin: 0.5, kept: [0, 1], conflict: true }) }))).toBe('marks');
  });

  it('trusts the search’s own lead when the other same-art prints look clearly different', () => {
    const check = (print: NonNullable<NonNullable<StoredCard['check']>['print']>) => ({ check: { print, ms: 1, times: {} } });
    // The CMM Forest (old frame), its bottom line covered by another card: the search puts it far ahead of the
    // Commander prints with the same art (modern frames); the picture check agrees, by less than 0.40.
    const forest = result([hit('cmm', '451', 0.894), hit('c16', '350', 0.703), hit('c17', '308', 0.688), hit('cm2', '310', 0.653), hit('g17', '5', 0.636)]);
    const kept = (v: Partial<StoredCard> = {}) => card(1, { result: forest, heightPx: 746, ...check({ pick: 0, how: 'checked: kept', margin: 0.227, kept: [0, 1, 2, 3, 4] }), ...v });
    expect(searchLead(kept())).toBeCloseTo(0.191, 3);
    expect(printDoubt(kept())).toBe(null);
    // A small card, or a lead under 0.15 (same-frame twins score within a few hundredths): the picture alone, orange.
    expect(printDoubt(kept({ heightPx: 333 }))).toBe('picture');
    const close = result([hit('m13', '172', 0.945), hit('m14', '171', 0.94), hit('m12', '173', 0.935)]);
    expect(printDoubt(card(1, { result: close, heightPx: 750, ...check({ pick: 0, how: 'checked: kept', margin: 0.2, kept: [0, 1, 2] }) }))).toBe('picture');
    // Wild Growth: the year left DMR's two prints, the retro one far ahead of the modern one.
    const growth = result([hit('dmr', '352', 0.882), hit('7ed', '282', 0.815), hit('dmr', '184', 0.707)]);
    expect(printDoubt(card(1, { result: growth, heightPx: 749, ...check({ pick: 0, how: 'checked: kept', margin: 0.342, kept: [0, 2] }) }))).toBe(null);
    // The picture check chose another print than the search ('checked'): the lead doesn't count.
    expect(printDoubt(card(1, { result: forest, heightPx: 746, ...check({ pick: 1, how: 'checked', margin: 0.2, kept: [0, 1, 2, 3, 4] }) }))).toBe('picture');
  });

  it('says why: a special promo with the same bottom line, not a bottom line unread', () => {
    const check = (print: NonNullable<NonNullable<StoredCard['check']>['print']>) => ({ check: { print, ms: 1, times: {} } });
    // Ranger Class (2026-12-02): "202/281 R AFR" read, the stamped and dated promos ruled out by their marks, the
    // in-store promo (PAFR #202a: a mark the marks don't know) left; the picture kept the search's pick by a hair.
    const ranger = result([hit('afr', '202', 0.86, { marks: 32 }), hit('pafr', '202s', 0.85, { marks: 34 }), hit('pafr', '202p', 0.85, { marks: 33 }), hit('pafr', '202a', 0.84, { marks: 176 })]);
    const read = { numbers: ['202'], text: 'ENCHANTMENT - CLASS 202/281 R AFR EN  SUZANNE HELMIGH' };
    const kept = (k: number[], r?: typeof read) => card(1, { result: ranger, ...check({ pick: 0, how: 'checked: kept', margin: 0.044, kept: k, marks: ['no stamp', 'no date'], read: r }) });
    expect(printDoubt(kept([0, 3], read))).toBe('promo');
    expect(doubtTwins(kept([0, 3], read)).map((h) => `${h.set} #${h.cn}`)).toEqual(['pafr #202a']);
    expect(cardStatus(kept([0, 3], read))).toBe('review');
    // Its bottom line not read: the picture alone chose.
    expect(printDoubt(kept([0, 3]))).toBe('picture');
    expect(doubtTwins(kept([0, 3]))).toEqual([]);
    // A stamped twin left too (its stamp not seen): check for the stamp.
    expect(printDoubt(kept([0, 2, 3], read))).toBe('twin');
    // Read, then compared among the prints the read left.
    expect(printDoubt(card(1, { result: ranger, ...check({ pick: 0, how: 'read + checked', margin: 0.6, kept: [0, 3], read }) }))).toBe('promo');
  });

  it('reads the finish from the card’s ★ or •, and asks when it couldn’t be read', () => {
    const marks = (line: [number, number, number], shoot = 0): MarksRead => ({ stamp: 0, date: 0, serial: 0, list: 0, shoot, line });
    // One print with this art (its frame has the ★ line), sold in both finishes.
    const modern = (m: MarksRead | null, lineSeen = true, v: Partial<StoredCard> = {}) =>
      card(1, { result: result([hit('m3c', '213', 0.86, { marks: 32 }), hit('tdc', '216', 0.83, { art: 2 })]), check: { ms: 1, times: {}, v: CHECK_VERSION, marks: m, lineSeen }, ...v });
    expect(cardFinish(modern(marks([0.01, 0.97, 0.02])))).toBe('foil');
    expect(cardFinish(modern(marks([0.95, 0.03, 0.02])))).toBe('nonFoil');
    expect(cardStatus(modern(marks([0.01, 0.97, 0.02])))).toBe('sure');
    // Not read: to review, the print's default meanwhile.
    const unread = modern(marks([0.5, 0.4, 0.1]));
    expect(finishDoubt(unread)).toBe('unread');
    expect(cardStatus(unread)).toBe('review');
    expect(cardFinish(unread)).toBe('nonFoil');
    // Its finish alone is in doubt (Gonti, the only print of its art): the Finish field is what to fix, not the print.
    expect(reviewWhy(unread)).toBe('finish');
    expect(reviewWhy(modern(marks([0.01, 0.97, 0.02])))).toBeNull();
    // The print in doubt too, or the name: those first.
    const twoPrints = result([hit('m3c', '213', 0.86, { marks: 32 }), hit('tdc', '216', 0.83, { marks: 32 })]);
    expect(reviewWhy(modern(marks([0.5, 0.4, 0.1]), true, { result: twoPrints }))).toBe('print');
    expect(reviewWhy(modern(marks([0.5, 0.4, 0.1]), true, { result: result([hit('m3c', '213', 0.45, { marks: 32 })]) }))).toBe('name');
    // Settled by the user: not to review any more.
    expect(reviewWhy({ ...unread, edit: { finish: 'nonFoil' } })).toBeNull();
    // A ★ where the bottom line wasn't read (a finger over it) isn't trusted.
    expect(finishDoubt(modern(marks([0.01, 0.97, 0.02]), false))).toBe('unread');
    // The user's finish settles it.
    expect(finishDoubt({ ...unread, edit: { finish: 'foil' } })).toBeNull();
    // The marks model failed, or an older check: nothing asked.
    expect(finishDoubt(modern(null))).toBeNull();
    expect(finishDoubt(card(1))).toBeNull();
    // An old frame (no foil mark), and a print sold in one finish: nothing to read.
    const old = card(1, { result: result([hit('m13', '1', 0.86, { marks: 0 })]), check: { ms: 1, times: {}, v: CHECK_VERSION, marks: marks([0.3, 0.3, 0.4]), lineSeen: true } });
    expect(finishDoubt(old)).toBeNull();
    const foilOnly = card(1, { result: result([hit('pm3c', '213s', 0.86, { marks: 34, finishes: 2 })]), check: { ms: 1, times: {}, v: CHECK_VERSION, marks: marks([0.3, 0.3, 0.4]), lineSeen: true } });
    expect(finishDoubt(foilOnly)).toBeNull();
    expect(cardFinish(foilOnly)).toBe('foil');
    // The shooting star on an old foil.
    const retro = card(1, { result: result([hit('7ed', '282', 0.86, { marks: 64 })]), check: { ms: 1, times: {}, v: CHECK_VERSION, marks: marks([0, 0, 1], 0.95), lineSeen: false } });
    expect(cardFinish(retro)).toBe('foil');
  });

  it('says when the card itself is in doubt, with the other cards it may be', () => {
    const named = (name: string) => ({ name, art: name.length });
    const hits = [hit('ecl', '322', 0.544, named('Spinerock Tyrant')), hit('ltr', '750z', 0.526, named('Mount Doom')), hit('pza', '6', 0.523, named('Ashcoat of the Shadow Swarm')), hit('ltr', '750', 0.495, named('Mount Doom'))];
    const doubt = nameDoubt(card(1, { result: result(hits) }));
    expect(doubt?.level).toBe('review');
    // Each other card once, by its best print.
    expect(doubt?.others.map((h) => `${h.name} ${h.cn}`)).toEqual(['Mount Doom 750z', 'Ashcoat of the Shadow Swarm 6']);
    expect(nameDoubt(card(1, { result: result(hits.map((h) => ({ ...h, score: h.score - 0.3 }))) }))?.level).toBe('unknown');
    // A sure name, a name read on the card, or the user's pick: no doubt.
    expect(nameDoubt(card(1))).toBe(null);
    expect(nameDoubt(card(1, { result: result(hits), check: { name: { pick: 1, how: 'code', read: '' }, ms: 1, times: {} } }))).toBe(null);
    expect(nameDoubt(card(1, { result: result(hits), edit: { print: hits[1] } }))).toBe(null);
  });

  it('follows the name read on the card', () => {
    const named = (name: string, art: number) => ({ name, art });
    const hits = [hit('sld', '1809', 0.59, named('Varragoth, Bloodsky Sire', 5)), hit('fic', '207', 0.568, named("Y'shtola, Night's Blessed", 7)), hit('fic', '215', 0.567, named("Y'shtola, Night's Blessed", 7))];
    const c = card(1, { result: result(hits), check: { name: { pick: 2, how: 'code', read: 'M 0215 FICEN' }, print: { pick: 2, how: 'read' }, ms: 1, times: {} } });
    expect(chosenPrint(c)?.cn).toBe('215');
    // The same-art prints are the name read's (indices into the search's top 20), the name read first.
    expect(sameArtPrints(c)).toEqual([2, 1]);
    expect(sameArtPrints(card(1, { result: result(hits) }))).toEqual([0]);
    expect(pickerPrints(c, hits).sameArt.map((p) => p.cn)).toEqual(['215', '207']);
    // Sure from the set code and number; to review from the name line alone (the picture's name wasn't sure).
    expect(cardStatus(c)).toBe('sure');
    expect(cardStatus({ ...c, check: { ...c.check!, name: { pick: 2, how: 'name line', read: "Y'shtola, Night's Blessed" } } })).toBe('review');
    expect(cardStatus(card(1, { result: result(hits) }))).toBe('review');
  });

  it('always offers the chosen print in the picker', () => {
    const liesa = (set: string, cn: string, art: number, score = 0) => hit(set, cn, score, { name: 'Liesa, Forgotten Archangel', art });
    const other = hit('mh3', '366', 0.5, { name: 'Shilgengar, Sire of Famine', art: 7 });
    const prints = [liesa('mid', '232', 5), liesa('mid', '319', 6), liesa('pmid', '232s', 5)];
    const keys = (ps: CardMatch[]) => ps.map((p) => `${p.set} ${p.cn}`);
    // The only print with its artwork in the top 20: no "Same artwork" group, so it heads the card's prints.
    const only = pickerPrints(card(1, { result: result([liesa('mid', '319', 6, 0.7), other]) }), prints);
    expect(only.sameArt).toEqual([]);
    expect(keys(only.others)).toEqual(['mid 319', 'mid 232', 'pmid 232s']);
    // Two same-art prints: their own group, the rest by set name.
    const two = pickerPrints(card(1, { result: result([liesa('mid', '232', 5, 0.7), liesa('pmid', '232s', 5, 0.69), other]) }), prints);
    expect(keys(two.sameArt)).toEqual(['mid 232', 'pmid 232s']);
    expect(keys(two.others)).toEqual(['mid 319']);
    // The user's pick among many prints comes first, ahead of "Show all".
    const many = Array.from({ length: 30 }, (_, i) => liesa(`s${String(i).padStart(2, '0')}`, '1', 9));
    const picked = pickerPrints(card(1, { result: result([liesa('mid', '319', 6, 0.7)]), edit: { print: many[29] } }), many);
    expect(keys(picked.others.slice(0, 2))).toEqual(['s29 1', 's00 1']);
  });

  it('exports the cards not sent yet, one item each', () => {
    const photos = [
      photo('p1', 1, {
        cards: [
          card(1, { check: { print: { pick: 1, how: 'read' }, language: { lang: 'fr', how: 'words' }, ms: 1, times: {} } }),
          card(3, { sentAt: 5 }),
          card(4, { edit: { finish: 'foil' } }),
        ],
      }),
    ];
    expect(toExportItems(photos).map((i) => i.lang)).toEqual(['fr', 'en']);
    expect(toExportItems(photos)).toEqual([
      { key: 'p1:1', cardId: '', scryfallId: 'tdc-216', name: 'Grenzo, Havoc Raiser', set: 'tdc', setName: 'TDC', cn: '216', finish: 'nonFoil', lang: 'fr', printLang: 'en', qty: 1, note: 'Scanned' },
      { key: 'p1:4', cardId: '', scryfallId: 'm3c-213', name: 'Grenzo, Havoc Raiser', set: 'm3c', setName: 'M3C', cn: '213', finish: 'foil', lang: 'en', printLang: 'en', qty: 1, note: 'Scanned' },
    ]);
    // To add them again: the sent ones too.
    expect(toExportItems(photos, { sent: true }).map((i) => i.key)).toEqual(['p1:1', 'p1:3', 'p1:4']);
  });

  it('chooses the cards to export: those not sent unless left out, those sent only when chosen again', () => {
    const cards = [
      { key: 'p1:1', sent: false },
      { key: 'p1:2', sent: true },
    ];
    const chosen = (c: ExportChoice) => cards.filter((x) => isChosen(c, x.key, x.sent)).map((x) => x.key);
    expect(chosen(ALL_NEW)).toEqual(['p1:1']);
    const both = choose(ALL_NEW, cards, true);
    expect(chosen(both)).toEqual(['p1:1', 'p1:2']);
    expect(chosen(choose(both, cards, false))).toEqual([]);
    expect(chosen(choose(both, [cards[0]], false))).toEqual(['p1:2']);
    // The choice given isn't changed.
    expect(chosen(ALL_NEW)).toEqual(['p1:1']);
  });

  describe('its print in its language', () => {
    const german = (v: Partial<StoredCard> = {}) => card(1, { check: { language: { lang: 'de', how: 'words' }, ms: 1, times: {} }, ...v });
    const deId = '0bd65683-24fc-41a5-adc9-80a3e5d0f6a6';

    it('is looked up only when the card’s language isn’t its print’s', () => {
      expect(langPrintWanted(card(1))).toBeNull();
      expect(langPrintWanted(german())).toEqual({ set: 'm3c', cn: '213', lang: 'de' });
      // A print printed only in Spanish, on a Spanish card: nothing to look up.
      const es = card(1, { edit: { lang: 'es' }, result: result([hit('ps11', '143', 0.9, { lang: 'es' })]) });
      expect(langPrintWanted(es)).toBeNull();
    });

    it('is shown once found, for that print and language only', () => {
      const c = withLangPrint(german(), { set: 'm3c', cn: '213', lang: 'de', scryfallId: deId });
      expect(shownPrint(c)).toMatchObject({ set: 'm3c', cn: '213', scryfallId: deId, lang: 'de', name: 'Grenzo, Havoc Raiser' });
      // Another language picked since: the German print isn't it any more (looked up again).
      const french = { ...c, edit: { lang: 'fr' } };
      expect(langPrintOf(french)).toBeUndefined();
      expect(shownPrint(french)).toMatchObject({ scryfallId: 'm3c-213', lang: 'en' });
      // A result for another print than the card's now is dropped.
      expect(withLangPrint(german(), { set: 'tdc', cn: '216', lang: 'de', scryfallId: deId }).langPrint).toBeUndefined();
      // Not printed in German: the print shown stays the English one.
      expect(shownPrint(withLangPrint(german(), { set: 'm3c', cn: '213', lang: 'de', scryfallId: null }))).toMatchObject({ scryfallId: 'm3c-213' });
    });

    it('is exported as itself once Moxfield’s card for it is known', () => {
      const found = withLangPrint(german(), { set: 'm3c', cn: '213', lang: 'de', scryfallId: deId });
      const photos = [photo('p1', 1, { cards: [found, card(2), { ...german({ n: 3 } as Partial<StoredCard>), sentAt: 1 }] })];
      expect(moxfieldIdsToFind(photos)).toEqual([{ photoId: 'p1', n: 1, scryfallId: deId }]);
      // A card sent already is looked up only to add it again.
      const again = [photo('p1', 1, { cards: [{ ...found, sentAt: 1 }] })];
      expect(moxfieldIdsToFind(again)).toEqual([]);
      expect(moxfieldIdsToFind(again, { sent: true })).toEqual([{ photoId: 'p1', n: 1, scryfallId: deId }]);
      // Before: the English print with its Language set (Moxfield's CSV import).
      expect(toExportItems(photos)[0]).toMatchObject({ cardId: '', scryfallId: 'm3c-213', lang: 'de', printLang: 'en' });
      // After: the German print, by Moxfield's card (added on its own).
      const withId = [photo('p1', 1, { cards: [{ ...found, langPrint: { ...found.langPrint!, moxfieldId: 'LDnBp' } }] })];
      expect(moxfieldIdsToFind(withId)).toEqual([]);
      expect(toExportItems(withId)[0]).toMatchObject({ cardId: 'LDnBp', scryfallId: deId, set: 'm3c', cn: '213', lang: 'de', printLang: 'de' });
      // Moxfield has none: as before.
      const none = [photo('p1', 1, { cards: [{ ...found, langPrint: { ...found.langPrint!, moxfieldId: null } }] })];
      expect(moxfieldIdsToFind(none)).toEqual([]);
      expect(toExportItems(none)[0]).toMatchObject({ cardId: '', scryfallId: 'm3c-213', printLang: 'en' });
    });
  });
});

describe('a card found again with a newer detector', () => {
  const hit = (name: string, score: number) => ({ name, score });
  it('takes the new outline when it names the same card, a little lower or higher', () => {
    expect(takesNewOutline(hit('Ty Lee, Chi Blocker', 0.84), hit('Ty Lee, Chi Blocker', 0.83))).toBe(true);
    expect(takesNewOutline(hit('Ty Lee, Chi Blocker', 0.84), hit('Ty Lee, Chi Blocker', 0.86))).toBe(true);
    expect(takesNewOutline(hit('Ty Lee, Chi Blocker', 0.84), hit('Ty Lee, Chi Blocker', 0.84 - REFIND_DROP))).toBe(true);
  });
  it('keeps the old one when the new names another card, or its match drops clearly', () => {
    expect(takesNewOutline(hit('Ty Lee, Chi Blocker', 0.84), hit('Ty Lee, Artful Acrobat', 0.9))).toBe(false);
    expect(takesNewOutline(hit('Ty Lee, Chi Blocker', 0.84), hit('Ty Lee, Chi Blocker', 0.78))).toBe(false);
    expect(takesNewOutline(undefined, hit('Ty Lee, Chi Blocker', 0.9))).toBe(false);
  });
});
