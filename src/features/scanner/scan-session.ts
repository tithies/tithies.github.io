/**
 * The Scanner page's scan session: every photo added, its cards as found and named, their print and language checks
 * and the user's corrections. It stays in IndexedDB ("tithies-scanner" → scanPhotos) until "Clear scan", so a reload
 * loses nothing. Pixels are kept as Blobs (an ImageBitmap can't be stored): the photo's own file, and each card's
 * cut-out as WebP. Quads are in the photo's full-resolution pixels (the page scans at full resolution).
 */
import type { Finish } from '@/lib/cards/types';
import type { Quad } from './geometry';
import type { CardMatch, MethodResult } from './pipeline';
import type { CardSource } from './protocol';
import type { CardCheck } from './scanner-check';
import { scannerDb } from './store';

/** What the user changed on a card. A correction is final: a later check never overwrites it. */
export interface CardEdit {
  /** The print picked by the user (an every-print index row: its finishes and artwork come along). */
  print?: CardMatch;
  /** The user moved its corners (or drew it): its outline is theirs, a newer detector's doesn't replace it. Not kept
   * before 2026-12-07. */
  outline?: true;
  /** Scryfall language code. */
  lang?: string;
  finish?: Finish;
}

export interface StoredCard {
  /** Number shown on the photo (1-based). */
  n: number;
  quad: Quad;
  heightPx: number;
  source: CardSource;
  /** The flattened card (488 × 680), WebP. */
  crop: Blob;
  /** The search's answer (padded · CLS), with the every-print index's top 20 (`more`) for the check and the print picker. */
  result: MethodResult;
  /** The print and language check (phase 3), once done; the text lines read are not kept. */
  check?: Omit<CardCheck, 'lines'>;
  edit?: CardEdit;
  /** When it went out in an export (it isn't sent twice). */
  sentAt?: number;
  /** Its print in its language, when that isn't the print's own (scan-export.ts `langPrintOf`). */
  langPrint?: LangPrint;
}

/**
 * A card's print in the card's language: the index has the English prints only (but for those printed only in another
 * language), so a German card taken for M19 #251 is looked up as M19 #251 in German. Kept for what it was looked up
 * for: a new print or language is looked up again.
 */
export interface LangPrint {
  set: string;
  cn: string;
  lang: string;
  /** Scryfall's print in that language (its pictures), or null: it wasn't printed in that language. */
  scryfallId: string | null;
  /** Moxfield's card for it (looked up when exporting to Moxfield), or null: Moxfield has none. */
  moxfieldId?: string | null;
}

export type PhotoStatus = 'queued' | 'named' | 'failed';

export interface StoredPhoto {
  /** Stable id (the engine's photo ids are per page load). */
  id: string;
  name: string;
  size: number;
  type: string;
  /** The photo file itself. */
  blob: Blob;
  addedAt: number;
  /** Full-resolution size, once named (0 before). */
  width: number;
  height: number;
  status: PhotoStatus;
  error?: string;
  cards: StoredCard[];
  /** The highest card number it has had: a deleted card's number isn't given again (absent before 2026-12-01). */
  lastN?: number;
  /** The detector its cards were found with (its file's SHA-256; absent before 2026-12-07): a newer one finds them
   * again once (scan-queue.ts needsRefind). */
  detector?: string;
}

/** Equal values, Blobs by size and type: a photo read again from storage comes with new Blobs of the same pictures (a
 * cut-out changes only with its card's corners, compared too). */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (a instanceof Blob || b instanceof Blob) return a instanceof Blob && b instanceof Blob && a.size === b.size && a.type === b.type;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  const ka = Object.keys(a);
  const rb = b as Record<string, unknown>;
  return ka.length === Object.keys(b).length && ka.every((k) => k in rb && same((a as Record<string, unknown>)[k], rb[k]));
}

/**
 * `next` (a photo as saved) with what didn't change taken from `prev` (the page's copy of it): the same card objects,
 * and the same photo when nothing changed. Read from storage, every card is a new object even when it's the same, and
 * the page would draw them all again (it draws again only what changed: memo, and the statuses kept per object).
 */
export function keepUnchanged(prev: StoredPhoto | undefined, next: StoredPhoto): StoredPhoto {
  if (!prev || prev === next) return next;
  const before = new Map(prev.cards.map((c) => [c.n, c]));
  let changed = prev.cards.length !== next.cards.length;
  const cards = next.cards.map((c, i) => {
    const old = before.get(c.n);
    if (!old || !same(old, c)) {
      changed = true;
      return c;
    }
    if (prev.cards[i] !== old) changed = true;
    return old;
  });
  const { cards: _p, ...was } = prev;
  const { cards: _n, ...now } = next;
  return !changed && same(was, now) ? prev : { ...next, cards };
}

/** The session's photos, oldest first. */
export async function sessionPhotos(): Promise<StoredPhoto[]> {
  return scannerDb.scanPhotos.orderBy('addedAt').toArray();
}

/** New photos, queued to be scanned (ids made here; `now` and `id` for the tests). */
export async function addSessionPhotos(files: readonly File[], now = Date.now(), id: () => string = () => crypto.randomUUID()): Promise<StoredPhoto[]> {
  const rows: StoredPhoto[] = files.map((f, i) => ({ id: id(), name: f.name, size: f.size, type: f.type, blob: f, addedAt: now + i, width: 0, height: 0, status: 'queued', cards: [] }));
  await scannerDb.scanPhotos.bulkAdd(rows);
  return rows;
}

export async function saveSessionPhoto(p: StoredPhoto): Promise<void> {
  await scannerDb.scanPhotos.put(p);
}

/** Changes one card (by its number) of a stored photo and returns the photo as saved, or null when it's gone. */
export async function updateSessionCard(photoId: string, n: number, change: (c: StoredCard) => StoredCard): Promise<StoredPhoto | null> {
  return scannerDb.transaction('rw', scannerDb.scanPhotos, async () => {
    const p = await scannerDb.scanPhotos.get(photoId);
    if (!p) return null;
    const next = { ...p, cards: p.cards.map((c) => (c.n === n ? change(c) : c)) };
    await scannerDb.scanPhotos.put(next);
    return next;
  });
}

/** Saves a photo the session still has (one removed while it was being scanned stays removed). */
export async function replaceSessionPhoto(p: StoredPhoto): Promise<boolean> {
  return scannerDb.transaction('rw', scannerDb.scanPhotos, async () => {
    if (!(await scannerDb.scanPhotos.get(p.id))) return false;
    await scannerDb.scanPhotos.put(p);
    return true;
  });
}

/**
 * A card named again from corners the user gave: it replaces the card of its number, keeping that card's corrections
 * and sent mark as they are now (made while it was being named); number 0 adds it, numbered after the others.
 * Returns the photo as saved and the card's number, or null when the photo is gone, or the card (deleted meanwhile).
 */
export async function putSessionCard(photoId: string, card: Omit<StoredCard, 'edit' | 'sentAt'>, opts: { outline?: boolean } = {}): Promise<{ photo: StoredPhoto; n: number } | null> {
  return scannerDb.transaction('rw', scannerDb.scanPhotos, async () => {
    const p = await scannerDb.scanPhotos.get(photoId);
    if (!p) return null;
    const old = card.n ? p.cards.find((c) => c.n === card.n) : undefined;
    if (card.n && !old) return null;
    const n = old ? old.n : nextCardNumber(p);
    // The user's corners (opts.outline): marked, so a newer detector leaves them.
    const edit = opts.outline ? { ...old?.edit, outline: true as const } : old?.edit;
    const put: StoredCard = { ...card, n, ...(edit ? { edit } : {}), ...(old?.sentAt ? { sentAt: old.sentAt } : {}) };
    const next = { ...p, cards: old ? p.cards.map((c) => (c.n === n ? put : c)) : [...p.cards, put], lastN: Math.max(lastNumber(p), n) };
    await scannerDb.scanPhotos.put(next);
    return { photo: next, n };
  });
}

/** A card found again by a newer detector: its new outline, cut-out and search (its check then reads it again). */
export type Refound = Pick<StoredCard, 'quad' | 'heightPx' | 'crop' | 'result'>;

/** The user made the card theirs (corrected, moved its corners, drew it) or sent it: a newer detector leaves it. */
export const keptAsIs = (c: StoredCard): boolean => !!(c.edit?.print || c.edit?.lang || c.edit?.finish || c.edit?.outline || c.sentAt || c.source === 'user');

const sameCorners = (a: Quad, b: Quad) => a.every((p, i) => p.x === b[i].x && p.y === b[i].y);

/**
 * A photo's cards found again with the detector `detector`: each card of `refound` (by number) takes its new outline
 * if it's still as it was then (`from`: not moved, corrected or sent meanwhile), and its check goes (read again); the
 * photo is marked as found with that detector. Returns the photo as saved, or null when it's gone.
 */
export async function refindSessionPhoto(photoId: string, detector: string, refound: ReadonlyMap<number, { from: Quad; card: Refound }>): Promise<StoredPhoto | null> {
  return scannerDb.transaction('rw', scannerDb.scanPhotos, async () => {
    const p = await scannerDb.scanPhotos.get(photoId);
    if (!p) return null;
    const cards = p.cards.map((c) => {
      const r = refound.get(c.n);
      if (!r || keptAsIs(c) || !sameCorners(c.quad, r.from)) return c;
      const { check: _check, ...rest } = c;
      return { ...rest, ...r.card };
    });
    const next: StoredPhoto = { ...p, cards, detector };
    await scannerDb.scanPhotos.put(next);
    return next;
  });
}

/** The highest number a photo's cards have had (deleted ones too). */
const lastNumber = (p: StoredPhoto): number => p.cards.reduce((m, c) => Math.max(m, c.n), p.lastN ?? 0);

/** The number of a card the user adds to a photo: after every number it has had, so a deleted card's isn't reused. */
export const nextCardNumber = (p: StoredPhoto): number => lastNumber(p) + 1;

/** Deletes one card of a photo (the others keep their numbers); returns the photo as saved, or null when it's gone. */
export async function deleteSessionCard(photoId: string, n: number): Promise<StoredPhoto | null> {
  return scannerDb.transaction('rw', scannerDb.scanPhotos, async () => {
    const p = await scannerDb.scanPhotos.get(photoId);
    if (!p) return null;
    const next = { ...p, cards: p.cards.filter((c) => c.n !== n), lastN: lastNumber(p) };
    await scannerDb.scanPhotos.put(next);
    return next;
  });
}

/** Marks cards as sent (keys "photo id:number", as the export items'); returns the photos changed. */
export async function markSessionSent(keys: readonly string[], at = Date.now()): Promise<StoredPhoto[]> {
  const byPhoto = new Map<string, Set<number>>();
  for (const k of keys) {
    const i = k.lastIndexOf(':');
    const set = byPhoto.get(k.slice(0, i)) ?? byPhoto.set(k.slice(0, i), new Set()).get(k.slice(0, i))!;
    set.add(Number(k.slice(i + 1)));
  }
  return scannerDb.transaction('rw', scannerDb.scanPhotos, async () => {
    const out: StoredPhoto[] = [];
    for (const [id, ns] of byPhoto) {
      const p = await scannerDb.scanPhotos.get(id);
      if (!p) continue;
      const next = { ...p, cards: p.cards.map((c) => (ns.has(c.n) ? { ...c, sentAt: at } : c)) };
      await scannerDb.scanPhotos.put(next);
      out.push(next);
    }
    return out;
  });
}

export async function removeSessionPhoto(photoId: string): Promise<void> {
  await scannerDb.scanPhotos.delete(photoId);
}

export async function clearScannerSession(): Promise<void> {
  await scannerDb.scanPhotos.clear();
}

/** The session's size: photos, cards, and bytes (the photo files and the cut-outs). */
export async function measureScannerSession(): Promise<{ photos: number; cards: number; bytes: number }> {
  let photos = 0;
  let cards = 0;
  let bytes = 0;
  await scannerDb.scanPhotos.each((p) => {
    photos++;
    cards += p.cards.length;
    bytes += p.blob.size + p.cards.reduce((s, c) => s + c.crop.size + 2000, 0) + 500;
  });
  return { photos, cards, bytes };
}

/** A card cut-out as a WebP Blob (browser only: OffscreenCanvas). */
export async function cropBlob(bitmap: ImageBitmap, quality = 0.85): Promise<Blob> {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No 2D canvas');
  ctx.drawImage(bitmap, 0, 0);
  return canvas.convertToBlob({ type: 'image/webp', quality });
}
