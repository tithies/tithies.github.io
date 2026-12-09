import type { CardMatch, MethodResult } from '@/features/scanner/pipeline';
import { cardStatus } from '@/features/scanner/scan-export';
import { FIND_WEIGHT, photoSummary, scanCounts, scanProgress } from '@/features/scanner/scan-progress';
import { recheckKey, setMarksRecheck, setRecheckKey } from '@/features/scanner/scan-queue';
import type { StoredCard, StoredPhoto } from '@/features/scanner/scan-session';

const quad = [
  { x: 0, y: 0 },
  { x: 63, y: 0 },
  { x: 63, y: 88 },
  { x: 0, y: 88 },
] as StoredCard['quad'];
const hit = (name: string, score: number): CardMatch => ({ scryfallId: name, name, set: 'abc', setName: 'ABC', cn: '1', lang: 'en', score, art: 1, finishes: 1 }) as CardMatch;
const result = (score: number): MethodResult => ({ candidates: [hit('Sure Card', score)], more: [hit('Sure Card', score), hit('Other Card', score - 0.3)], margin: 0.3, turned: false });
const checked = { check: { print: { pick: 0, how: 'only print' as const }, ms: 1, times: {} } };
/** A card: sure and read, unless told otherwise. */
const card = (n: number, v: Partial<StoredCard> = {}): StoredCard => ({ n, quad, heightPx: 900, source: 'model', result: result(0.9), ...checked, ...v });
const photo = (id: string, v: Partial<StoredPhoto> = {}): StoredPhoto => ({ id, name: `${id}.jpg`, size: 3, type: 'image/jpeg', addedAt: 1, width: 4000, height: 3000, status: 'named', cards: [], ...v });
const state = (p: StoredPhoto, opts: { finding?: boolean; reading?: boolean } = {}) => photoSummary(p, { checking: true, ...opts }).state;

describe('scanner photo states', () => {
  it('tells waiting, scanning, reading, failed and empty photos', () => {
    expect(state(photo('a', { status: 'queued' }))).toBe('waiting');
    expect(state(photo('a', { status: 'queued' }), { finding: true })).toBe('finding');
    expect(state(photo('a', { status: 'failed' }))).toBe('failed');
    expect(state(photo('a'))).toBe('empty');
    const unread = photo('a', { cards: [card(1), card(2, { check: undefined })] });
    expect(state(unread)).toBe('toRead');
    expect(state(unread, { reading: true })).toBe('reading');
    expect(photoSummary(unread, { checking: true })).toMatchObject({ cards: 2, pending: 1, review: 0 });
  });

  it('tells photos to review, all sure, and all added', () => {
    expect(state(photo('a', { cards: [card(1), card(2)] }))).toBe('sure');
    const unsure = photo('a', { cards: [card(1), card(2, { result: result(0.5) })] });
    expect(state(unsure)).toBe('review');
    expect(photoSummary(unsure, { checking: true }).review).toBe(1);
    // A card the user corrected counts as done.
    expect(state(photo('a', { cards: [card(1), card(2, { result: result(0.5), edit: { lang: 'fr' } })] }))).toBe('sure');
    expect(state(photo('a', { cards: [card(1, { sentAt: 5 }), card(2, { sentAt: 5, result: result(0.5) })] }))).toBe('sent');
    // Some sent, the rest to review: to review.
    expect(state(photo('a', { cards: [card(1, { sentAt: 5 }), card(2, { result: result(0.5) })] }))).toBe('review');
  });

  it('gives the same summary for the same photo, worked out again when what is read again changes', () => {
    const old = { check: { print: { pick: 0, how: 'only print' as const }, ms: 1, times: {}, v: 3 } };
    const p = photo('a', { cards: [card(1, old), card(2)] });
    const s = photoSummary(p, { checking: true });
    expect(photoSummary(p, { checking: true })).toBe(s);
    expect(photoSummary(p, { checking: true, reading: true })).not.toBe(s);
    // The marks model installed: checks made before it (v 3) are read again once.
    try {
      setMarksRecheck(true, true, 1);
      expect(recheckKey()).toBe(4);
      expect(photoSummary(p, { checking: true })).toMatchObject({ pending: 2 });
      expect(cardStatus(p.cards[0], { checking: true })).toBe('pending');
      expect(scanCounts([p], true)).toMatchObject({ checked: 0, toCheck: 2 });
    } finally {
      setMarksRecheck(false);
    }
    expect(photoSummary(p, { checking: true })).toBe(s);
    expect(cardStatus(p.cards[0], { checking: true })).toBe('sure');
    expect(scanCounts([p], true)).toMatchObject({ checked: 2, toCheck: 0 });
  });

  it('reads again in a watching tab what the working tab reads again', () => {
    const p = photo('a', { cards: [card(1, { check: { print: { pick: 0, how: 'only print' }, ms: 1, times: {}, v: 4 } })] });
    try {
      // The working tab with marks v2 and the prints' years: 3 + 2.
      expect(setRecheckKey(5)).toBe(5);
      expect(photoSummary(p, { checking: true }).pending).toBe(1);
      expect(setRecheckKey(0)).toBe(0);
      expect(photoSummary(p, { checking: true }).pending).toBe(0);
    } finally {
      setMarksRecheck(false);
    }
  });
});

describe('scanner progress', () => {
  const base = { named: 0, checked: 0, read: 0 };

  it('is nothing when nothing is left to do', () => {
    expect(scanProgress([photo('a', { cards: [card(1)] })], base, true)).toBe(null);
  });

  it('counts photos while finding the cards, then cards and photos while reading them', () => {
    // Two photos to scan, none scanned: 6 cards each guessed.
    const two = [photo('a', { status: 'queued' }), photo('b', { status: 'queued' })];
    const p0 = scanProgress(two, base, true, { done: 2, total: 4 })!;
    expect(p0).toMatchObject({ step: 1, steps: 2, photo: { at: 1, of: 2 } });
    expect(p0.done).toBeCloseTo(0.5 * FIND_WEIGHT);
    expect(p0.total).toBeCloseTo(2 * FIND_WEIGHT + 12);
    // Both scanned (4 and 2 cards), 3 cards read: photo a still has 1 to read, b 2.
    const scanned = [photo('a', { cards: [card(1), card(2), card(3), card(4, { check: undefined })] }), photo('b', { cards: [card(1, { check: undefined }), card(2, { check: undefined })] })];
    const p1 = scanProgress(scanned, base, true)!;
    expect(p1).toMatchObject({ step: 2, photo: { at: 1, of: 2 }, card: { at: 4, of: 6 } });
    expect(p1.done).toBeCloseTo(2 * FIND_WEIGHT + 3);
    expect(p1.total).toBeCloseTo(2 * FIND_WEIGHT + 6);
    // Counted from where the work started: a photo read before isn't part of the run.
    const p2 = scanProgress([photo('z', { cards: [card(1)] }), ...scanned], { named: 1, checked: 1, read: 1 }, true)!;
    expect(p2).toMatchObject({ step: 2, photo: { at: 1, of: 2 }, card: { at: 4, of: 6 } });
  });

  it('has one step when the scan doesn’t read the cards', () => {
    const p = scanProgress([photo('a'), photo('b', { status: 'queued' })], { named: 0, checked: 0, read: 0 }, false)!;
    expect(p).toMatchObject({ step: 1, steps: 1, photo: { at: 2, of: 2 }, done: FIND_WEIGHT, total: 2 * FIND_WEIGHT });
  });
});
