/**
 * One photo through the prototype: decode (phone orientation applied), optionally shrink it (to
 * find the smallest card size that still works), detect the cards, then for each card take its
 * features (upright and turned 180°) and name them against the every-print index (a Namer), keeping the way up whose
 * best hit scores higher.
 */
import type { ScannerEngine } from './engine-client';
import { cleanupShapes, type CleanupReason } from './cleanup';
import { boundingBox, centroid, quadSize, type Box, type Quad } from './geometry';
import { nameMargin, type Hit } from './match';
import { nameSure } from './name-check';
import { RUNS } from './models';
import type { CardFeatures, CardSource, DetectedCard, DetectOptions, RejectedShape } from './protocol';
import type { PrintInfo } from './reference';
import { NAME_LIMITS } from './name-check';
import { candidates } from './print-check';
import { CHECK_METHOD, CHECKED_METHOD, checkCard, type CardCheck, type TextModels } from './scanner-check';

export const TOP_K = 5;
/** Pictures per model run (engine/features.ts BATCH): each card is 2 ways up × its model runs. */
const PICTURES = 16;
/** Cards per engine call: one batch, so 4 cards with both model runs, 8 with one (the every-print index). */
const cardGroup = (runs: readonly string[] | undefined) => Math.max(1, Math.floor(PICTURES / (2 * (runs?.length ?? RUNS.length))));

export interface CardMatch extends PrintInfo {
  score: number;
}

export interface MethodResult {
  candidates: CardMatch[];
  /** The every-print index's top 20 (phase 3 picks among the same-art prints there). */
  more?: CardMatch[];
  /** Lead of the best hit over the first other card name. */
  margin: number;
  /** The card matched better turned 180° (it was upside down in the photo). */
  turned: boolean;
  /** The other way up's top 20, kept when the name isn't sure: the check may take the card that way when its text
   * reads that way (name-check.ts otherWay). */
  other?: CardMatch[];
}

export interface ScannedCard {
  /** Number shown on the photo (1-based, top to bottom then left to right). */
  n: number;
  quad: Quad;
  box: Box;
  source: CardSource;
  shapeScore: number;
  heightPx: number;
  crop: ImageBitmap;
  byMethod: Record<string, MethodResult>;
  /** Features + search time (its share of its group's). */
  ms: number;
  /** Phase 3: the print among same-art reprints and the language (scanner-check.ts). */
  check?: CardCheck;
}

export interface ScannedPhoto {
  id: string;
  file: string;
  /** Size scanned (after the simulated resolution). */
  width: number;
  height: number;
  /** Share of the original resolution scanned (1 = full). */
  scale: number;
  cards: ScannedCard[];
  rejected: RejectedShape[];
  timings: { loadMs: number; detectMs: number; cardsMs: number; totalMs: number };
}

export interface ScanOptions extends DetectOptions {
  /** Share of the photo's resolution to scan (1, 0.5, 0.33, 0.25). */
  scale: number;
  /** Drop bad shapes once named (cleanup.ts; default on). */
  cleanup?: boolean;
  /** Phase 3 (every-print index only): the print among same-art reprints, the language. */
  check?: CheckOptions | null;
  /** Stops between two groups of cards (throws ScanStopped): the user cleared the scan, or left the page. */
  stop?: () => boolean;
  /** The photo already loaded in the engine and its cards found (findCards, for `file` at this `scale`): it starts
   * there, and releases it as it would its own. */
  found?: FoundPhoto;
  /** Called once every card's vectors are made, before the search: the engine is free for the next photo. */
  onFeatures?: () => void;
}

/** A photo loaded in the engine (`id`) with its cards found: scanPhoto's first steps. */
export interface FoundPhoto {
  id: string;
  width: number;
  height: number;
  cards: DetectedCard[];
  loadMs: number;
  detectMs: number;
}

/** Decodes and loads a photo (loadPhoto) and finds its cards. The caller gives it to scanPhoto, or releases it
 * (`releasePhoto`). */
export async function findCards(engine: ScannerEngine, file: Blob, opts: Pick<ScanOptions, 'scale' | 'modelThreshold'>): Promise<FoundPhoto> {
  const t0 = performance.now();
  const { id, width, height } = await loadPhoto(engine, file, opts.scale);
  const t1 = performance.now();
  try {
    const det = await engine.call({ type: 'detect', photoId: id, options: { modelThreshold: opts.modelThreshold } });
    return { id, width, height, cards: det.cards, loadMs: t1 - t0, detectMs: performance.now() - t1 };
  } catch (e) {
    await engine.call({ type: 'releasePhoto', photoId: id }).catch(() => undefined);
    throw e;
  }
}

/** A scan stopped by its `stop` option. */
export class ScanStopped extends Error {
  constructor() {
    super('Stopped');
  }
}

/** The method the cleanup reads names and scores from (the one kept: padded · CLS). */
export const CLEANUP_METHOD = 'dino-pad-cls';

/** Numbering order: rows top to bottom (a row: centres within half a card height), then left to right. */
function readingOrder<T extends { quad: Quad }>(cards: T[]): T[] {
  if (!cards.length) return cards;
  const hs = cards.map((c) => quadSize(c.quad).h).sort((a, b) => a - b);
  const rowH = Math.max(1, hs[hs.length >> 1] * 0.5);
  return [...cards].sort((a, b) => {
    const ca = centroid(a.quad);
    const cb = centroid(b.quad);
    return Math.round(ca.y / rowH) - Math.round(cb.y / rowH) || ca.x - cb.x;
  });
}

/**
 * What names cards: the every-print index (padded · CLS, searched in the search worker; print-index.ts). One call names
 * many cards (the search reads the index once).
 */
export interface Namer {
  /** Pictures it names against. */
  size: number;
  /** Its prints (the labelling mode's print picker). */
  prints: readonly PrintInfo[];
  /** The model runs its methods need (models.ts RUNS ids; all of them when absent). */
  runs?: readonly string[];
  /** The vectors it reads (models.ts VARIANTS ids; all of its runs' when absent): the others aren't made. */
  variants?: readonly string[];
  name(cards: readonly Pick<CardFeatures, 'upright' | 'turned'>[]): Promise<Record<string, MethodResult>[]>;
}

/** Queries of each card, upright then turned, to search: [upright 0, turned 0, upright 1, …]. */
export const sideQueries = (cards: readonly Pick<CardFeatures, 'upright' | 'turned'>[], method: string) => cards.flatMap((f) => [f.upright.vectors[method], f.turned.vectors[method]]);

/** Hits of [upright, turned] pairs → each card's result, keeping the way up whose best hit scores higher. */
export function pairResults(hits: readonly Hit[][], prints: readonly PrintInfo[]): MethodResult[] {
  const out: MethodResult[] = [];
  for (let i = 0; i + 1 < hits.length; i += 2) {
    const up = hits[i];
    const down = hits[i + 1];
    const turned = (down[0]?.score ?? -Infinity) > (up[0]?.score ?? -Infinity);
    const h = turned ? down : up;
    const all = h.map((x) => ({ ...prints[x.index], score: x.score }));
    // Shown, scored and used for the margin: the first TOP_K, as always; the rest is phase 3's pool.
    const top = h.slice(0, TOP_K);
    const other = nameSure(all) ? undefined : (turned ? up : down).map((x) => ({ ...prints[x.index], score: x.score }));
    out.push({ candidates: all.slice(0, TOP_K), ...(h.length > TOP_K ? { more: all } : {}), margin: nameMargin(top, (j) => prints[j].name), turned, ...(other ? { other } : {}) });
  }
  return out;
}

/** Names cards at corners placed by hand, in a photo already loaded in the engine (full-resolution pixels). */
export async function nameQuads(engine: ScannerEngine, photoId: string, quads: readonly Quad[], namer: Namer | null): Promise<{ crop: ImageBitmap; heightPx: number; byMethod: Record<string, MethodResult> }[]> {
  const feats: CardFeatures[] = [];
  const runs = namer?.runs ? [...namer.runs] : undefined;
  const variants = namer?.variants ? [...namer.variants] : undefined;
  const group = cardGroup(runs);
  for (let g = 0; g < quads.length; g += group) feats.push(...(await engine.call({ type: 'cardFeatures', photoId, quads: quads.slice(g, g + group), runs, variants })).cards);
  const named = namer?.size ? await namer.name(feats) : feats.map(() => ({}));
  return feats.map((f, i) => ({ crop: f.crop, heightPx: f.heightPx, byMethod: named[i] }));
}

let nextPhoto = 1;

/**
 * Decodes a photo (phone orientation applied), shrinks it to `scale`, and loads it into the engine under a new id
 * (release it with `releasePhoto`). Quads are in the loaded photo's pixels: full resolution at scale 1.
 */
export async function loadPhoto(engine: ScannerEngine, file: Blob, scale = 1): Promise<{ id: string; width: number; height: number }> {
  let bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  if (scale < 1) {
    const small = await createImageBitmap(bitmap, {
      resizeWidth: Math.max(1, Math.round(bitmap.width * scale)),
      resizeHeight: Math.max(1, Math.round(bitmap.height * scale)),
      resizeQuality: 'high',
    });
    bitmap.close();
    bitmap = small;
  }
  const id = `p${nextPhoto++}`;
  const { width, height } = await engine.call({ type: 'loadPhoto', photoId: id, bitmap }, [bitmap]);
  return { id, width, height };
}

/** Phase 3's options: the print among same-art reprints, the language. */
export interface CheckOptions {
  models: TextModels;
  prints: boolean;
  language: boolean;
}

/**
 * Cards checked at once: while one card's pictures download and its visual check runs on the engine's workers, the
 * next ones' text is found and read on the GPU. A card checking its pictures leaves its place to the next card (it
 * no longer reads anything but its language's lines), up to CARDS_AT_MOST cards under way in all.
 */
export const CARDS_IN_FLIGHT = 4;
export const CARDS_AT_MOST = 8;

/**
 * The order cards are checked in: those whose artwork has other prints among their top 20 first (they may need the
 * visual check, the longest step, which then runs alongside the others' reading), then the rest, each in photo order.
 * The order changes no result.
 */
export function checkOrder(cards: readonly { result: MethodResult | undefined }[]): number[] {
  const many = (k: number) => candidates(cards[k].result?.more ?? cards[k].result?.candidates ?? []).length > 1;
  const all = cards.map((_, k) => k);
  return [...all.filter(many), ...all.filter((k) => !many(k))];
}

/** A photo whose cards to check: already loaded in the engine (`photoId`), or its file, loaded when its turn comes. */
export type PhotoToCheck = { cards: readonly { quad: Quad; result: MethodResult | undefined }[] } & ({ photoId: string } | { file: Blob });

/**
 * Phase 3 on the cards of several photos: each card's print and language (scanner-check.ts), from its search result
 * (it needs the every-print index's top 20, `more`; cards without one are skipped). Up to CARDS_IN_FLIGHT cards reading
 * at a time (CARDS_AT_MOST with those checking their pictures), the photos in order and each photo's cards in checkOrder,
 * so a photo's last visual checks run while the next photo's cards are read. A photo given by its file is loaded (full
 * resolution) as its first card starts, or as the photo before starts its last card, and released after its last.
 * `onCard` hears each card as it's done (photo index, card index); the next card doesn't wait for it. `stop` starts no
 * new card (the ones under way finish); `skip` passes over a card not started yet (it was deleted, or its photo
 * removed). A card that fails stops the others and its error is thrown.
 */
export async function checkPhotos(
  engine: ScannerEngine,
  photos: readonly PhotoToCheck[],
  opts: CheckOptions,
  onCard: (photo: number, k: number, out: { result: MethodResult; check: CardCheck; way?: MethodResult }) => void | Promise<void>,
  stop?: () => boolean,
  skip?: (photo: number, k: number) => boolean,
): Promise<void> {
  if (!opts.prints && !opts.language) return;
  const items = photos.flatMap((p, i) => checkOrder(p.cards).flatMap((k) => (p.cards[k].result?.more ? [{ i, k }] : [])));
  const left = photos.map((_, i) => items.filter((x) => x.i === i).length);
  const loaded = new Map<number, Promise<string>>();
  const idOf = (i: number): Promise<string> => {
    const p = photos[i];
    if ('photoId' in p) return Promise.resolve(p.photoId);
    let id = loaded.get(i);
    if (!id) loaded.set(i, (id = loadPhoto(engine, p.file).then((r) => r.id)));
    return id;
  };
  const release = async (i: number) => {
    const id = loaded.get(i);
    loaded.delete(i);
    if (id) await engine.call({ type: 'releasePhoto', photoId: await id }).catch(() => undefined);
  };
  let next = 0;
  let reading = 0;
  let underWay = 0;
  let error: { e: unknown } | null = null;
  let finish!: () => void;
  const done = new Promise<void>((r) => (finish = r));
  const doneOne = (i: number) => {
    // The photo's last card: nothing needs it any more.
    if (--left[i] === 0) void release(i);
  };
  const pump = () => {
    while (next < items.length && !error && reading < CARDS_IN_FLIGHT && underWay < CARDS_AT_MOST) {
      if (stop?.()) break;
      const { i, k } = items[next++];
      if (skip?.(i, k)) {
        doneOne(i);
        continue;
      }
      // The next photo loads while this one's last cards are read.
      const after = items[next]?.i;
      if (after !== undefined && after !== i) idOf(after).catch(() => undefined);
      reading++;
      underWay++;
      let reads = true;
      const leave = () => {
        if (!reads) return;
        reads = false;
        reading--;
        pump();
      };
      void (async () => {
        try {
          const c = photos[i].cards[k];
          const out = await checkCard(engine, opts.models, await idOf(i), c.quad, c.result!, { ...opts, onPictures: leave });
          leave();
          await onCard(i, k, out);
        } catch (e) {
          error ??= { e };
        } finally {
          leave();
          underWay--;
          doneOne(i);
          pump();
          if (!underWay && (error || stop?.() || next >= items.length)) finish();
        }
      })();
    }
    if (!underWay && (error || stop?.() || next >= items.length)) finish();
  };
  try {
    pump();
    await done;
    if (error) throw (error as { e: unknown }).e;
  } finally {
    // Stopped early: the photos loaded here and not finished.
    await Promise.all([...loaded.keys()].map(release));
  }
}

/** Phase 3 on the cards of a photo loaded in the engine (checkPhotos). */
export function checkCards(
  engine: ScannerEngine,
  photoId: string,
  cards: readonly { quad: Quad; result: MethodResult | undefined }[],
  opts: CheckOptions,
  onCard: (k: number, out: { result: MethodResult; check: CardCheck; way?: MethodResult }) => void | Promise<void>,
  stop?: () => boolean,
): Promise<void> {
  return checkPhotos(engine, [{ photoId, cards }], opts, (_, k, out) => onCard(k, out), stop);
}

export async function scanPhoto(
  engine: ScannerEngine,
  file: File,
  namer: Namer | null,
  opts: ScanOptions,
  onProgress?: (done: number, total: number) => void,
  onCheck?: (done: number, total: number) => void,
): Promise<ScannedPhoto> {
  const t0 = performance.now();
  const found = opts.found ?? (await findCards(engine, file, opts));
  const { id, width, height } = found;
  const t2 = performance.now();
  const cards: ScannedCard[] = [];
  let done = false;
  try {
    const ordered = readingOrder(found.cards);
    const feats: CardFeatures[] = [];
    const runs = namer?.runs ? [...namer.runs] : undefined;
    const variants = namer?.variants ? [...namer.variants] : undefined;
    const size = cardGroup(runs);
    if (opts.stop?.()) throw new ScanStopped();
    // Every group asked at once: the engine flattens the next group's cards while the GPU runs this one's.
    const groups: (typeof ordered)[] = [];
    for (let g = 0; g < ordered.length; g += size) groups.push(ordered.slice(g, g + size));
    const calls = groups.map((group) => engine.call({ type: 'cardFeatures', photoId: id, quads: group.map((c) => c.quad), runs, variants }));
    try {
      let tc = performance.now();
      for (const [gi, group] of groups.entries()) {
        const res = await calls[gi];
        const now = performance.now();
        const each = (now - tc) / group.length;
        tc = now;
        group.forEach((c, k) => {
          const f = res.cards[k];
          feats.push(f);
          cards.push({ n: gi * size + k + 1, quad: c.quad, box: boundingBox(c.quad), source: c.source, shapeScore: c.score, heightPx: f.heightPx, crop: f.crop, byMethod: {}, ms: each });
        });
        onProgress?.(cards.length, ordered.length);
      }
    } catch (e) {
      // A group failed: the cut-outs the others made are freed too.
      for (const r of await Promise.allSettled(calls)) if (r.status === 'fulfilled') for (const f of r.value.cards) if (!feats.includes(f)) f.crop.close();
      throw e;
    }
    opts.onFeatures?.();
    // Every card of the photo named in one search; its time shared among them.
    if (opts.stop?.()) throw new ScanStopped();
    const tn = performance.now();
    if (namer?.size && feats.length) {
      const named = await namer.name(feats);
      const each = (performance.now() - tn) / feats.length;
      cards.forEach((c, i) => {
        c.byMethod = named[i];
        c.ms += each;
      });
    }
    const t3 = performance.now();
    // Bad shapes go once named: an outline around neighbours, a second outline of one card.
    const drop =
      opts.cleanup !== false && namer?.size
        ? cleanupShapes(cards.map((c) => ({ quad: c.quad, score: c.byMethod[CLEANUP_METHOD]?.candidates[0]?.score ?? 0, name: c.byMethod[CLEANUP_METHOD]?.candidates[0]?.name })))
        : new Map<number, CleanupReason>();
    const kept = cards.filter((_, i) => !drop.has(i)).map((c, k) => ({ ...c, n: k + 1 }));
    // Phase 3, on the kept cards, while the photo is still in the engine.
    if (opts.check) {
      let checked = 0;
      await checkCards(engine, id, kept.map((c) => ({ quad: c.quad, result: c.byMethod[CHECKED_METHOD] })), opts.check, (k, { result, check }) => {
        const c = kept[k];
        c.byMethod = { ...c.byMethod, [CHECK_METHOD]: result };
        c.check = check;
        onCheck?.(++checked, kept.length);
      });
    }
    const dropped: RejectedShape[] = [...drop].map(([i, reason]) => {
      cards[i].crop.close();
      return { quad: cards[i].quad, reason };
    });
    done = true;
    return {
      id,
      file: file.name,
      width,
      height,
      scale: opts.scale,
      cards: kept,
      rejected: dropped,
      timings: { loadMs: found.loadMs, detectMs: found.detectMs, cardsMs: t3 - t2, totalMs: opts.found ? found.loadMs + found.detectMs + t3 - t2 : t3 - t0 },
    };
  } finally {
    // Stopped or failed: the cut-outs made so far are freed.
    if (!done) for (const c of cards) c.crop.close();
    await engine.call({ type: 'releasePhoto', photoId: id }).catch(() => undefined);
  }
}

/** Frees a scanned photo's bitmaps. */
export function disposePhoto(p: ScannedPhoto) {
  for (const c of p.cards) c.crop.close();
}

/** Confidence of one method's answer, for the outline colours (thresholds to tune from the measurements). */
export type Confidence = 'sure' | 'review' | 'unknown';

/** Limits on the best score and its margin over the next other name (name-check.ts). */
const LIMITS = NAME_LIMITS;

export function confidence(r: MethodResult | undefined): Confidence {
  const top = r?.candidates[0];
  if (!r || !top) return 'unknown';
  return top.score >= LIMITS.sure && r.margin >= LIMITS.margin ? 'sure' : top.score >= LIMITS.review ? 'review' : 'unknown';
}

/** The results without pixels, for "Copy results JSON". */
export function photoToJson(p: ScannedPhoto) {
  const round = (x: number) => Math.round(x * 1000) / 1000;
  return {
    file: p.file,
    width: p.width,
    height: p.height,
    scale: p.scale,
    timings: Object.fromEntries(Object.entries(p.timings).map(([k, v]) => [k, Math.round(v)])),
    cards: p.cards.map((c) => ({
      n: c.n,
      quad: c.quad.map((pt) => [Math.round(pt.x), Math.round(pt.y)]),
      source: c.source,
      heightPx: Math.round(c.heightPx),
      ms: Math.round(c.ms),
      ...(c.check
        ? {
            check: {
              name: c.check.name,
              print: c.check.print && { how: c.check.print.how, margin: c.check.print.margin === undefined ? undefined : round(c.check.print.margin), read: c.check.print.read },
              language: c.check.language,
              ...(c.check.v ? { marks: c.check.marks, marksSkipped: c.check.marksSkipped, lineSeen: c.check.lineSeen, finish: c.check.finish, printMarks: c.check.print?.marks, kept: c.check.print?.kept } : {}),
              ms: Math.round(c.check.ms),
              times: c.check.times,
            },
          }
        : {}),
      byMethod: Object.fromEntries(
        Object.entries(c.byMethod).map(([m, r]) => [
          m,
          { turned: r.turned, margin: round(r.margin), candidates: r.candidates.map((x) => ({ name: x.name, set: x.set, cn: x.cn, score: round(x.score) })) },
        ]),
      ),
    })),
  };
}
