/**
 * Phase 3 on the page: once a photo's cards are named against the every-print index, each card's name when its own
 * text names another of the top 20 (name-check.ts), its print among same-art reprints (print-check.ts) and its
 * language (language.ts). The engine cuts the card out (672 × 936),
 * reads its text (OCR models, loaded on first use from the installed Scanner files) and compares it with the
 * candidates' Scryfall pictures; the rules are the trainer's (verify.py), checked against its cases.
 */
import PQueue from 'p-queue';
import type { ScannerEngine } from './engine-client';
import type { Quad } from './geometry';
import { boxesWhere, languageOf, linesOf, otherScripts, stageFirst, type LanguageResult, type TextState } from './language';
import { nameMargin } from './match';
import type { CardMatch, MethodResult } from './pipeline';
import { checkName, nameFirst, nameSure, otherWay, type NameDecision } from './name-check';
import { afterVisual, againMatters, beforeVisual, bottomSeen, candidates, cornerSeen, finishOf, marksMatter, MAX_PICTURES, printedCodes, readAgain, type Finish, type FinishHow, type PrintDecision } from './print-check';
import type { MarksRead, TextLineRead, TextModelName } from './protocol';
import { ensureFile, hasMarks, hasOcr, marksVersion, MARKS_ROLE, type Installed, type OcrRole } from './published';
import { CHECK_VERSION, checkVersion } from './scan-queue';

export { CHECK_METHOD, CHECKED_METHOD } from './models';

const ROLE: Record<TextModelName, OcrRole> = { det: 'ocrDet', latin: 'ocrLatin', main: 'ocrMain', korean: 'ocrKorean', cyrillic: 'ocrCyrillic' };

/** A check made with the marks model at hand (CHECK_VERSION) reads the marks; older ones (no `v`) are read again once,
 * when the card isn't corrected (scan-queue.ts needsCheck). */
export { CHECK_VERSION };

export interface CardCheck {
  /** Taken the other way up from the search's: its text read that way (name-check.ts otherWay). The card's result is
   * the search's that way (`way` of checkCard). */
  flipped?: true;
  /** Another name of the top 20, read on the card (its `pick` and the print's are indices into `more`). */
  name?: NameDecision;
  print?: PrintDecision;
  /** The marks model's reading (null: the model failed or isn't there). */
  marks?: MarksRead | null;
  /** The bottom line's modern line was seen (its number or set code read): the ★ or • counts (print-check.ts finishOf). */
  lineSeen?: boolean;
  /** The finish the marks give the chosen print (scan-export.ts works it out again for another print). */
  finish?: { finish: Finish | null; how: FinishHow };
  /** CHECK_VERSION when the marks model was there to try. */
  v?: number;
  /** The marks weren't read: nothing about the card could depend on them (print-check.ts marksMatter). */
  marksSkipped?: boolean;
  language?: LanguageResult;
  /** Lines read with the Latin recognizer (for the page and the results JSON). */
  lines?: TextLineRead[];
  /** The bottom band's second, enlarged read (print-check.ts readAgain), when the first found no number on it. */
  again?: TextLineRead[];
  ms: number;
  /** Where the time went (ms): cut-out, models loaded, text found, first Latin reading, the name read (with the name line), pictures fetched, visual check, language (with its later readings). */
  times: Record<string, number>;
}

/** Scryfall: pictures politely (4 at a time, at most 8 a second), printed names by card name (cached). */
const scryfall = new PQueue({ concurrency: 4, intervalCap: 8, interval: 1000 });
const names = new Map<string, Promise<Record<string, string[]> | null>>();

export function printedNames(name: string, fetchFn: typeof fetch = fetch): Promise<Record<string, string[]> | null> {
  let p = names.get(name);
  if (!p) {
    p = (async () => {
      const out: Record<string, string[]> = {};
      let url: string | null = `https://api.scryfall.com/cards/search?${new URLSearchParams({ q: `!"${name}"`, unique: 'prints', include_multilingual: 'true' })}`;
      for (let page = 0; url && page < 4; page++) {
        const res = (await scryfall.add(() => fetchFn(url!, { headers: { Accept: 'application/json' } }))) as Response;
        if (!res.ok) return page ? out : null;
        const data = (await res.json()) as { data: { lang: string; name: string; printed_name?: string; card_faces?: { name: string; printed_name?: string }[] }[]; has_more?: boolean; next_page?: string };
        for (const c of data.data) {
          for (const face of c.card_faces ?? [c]) {
            const n = face.printed_name ?? c.printed_name ?? face.name ?? c.name;
            const list = (out[c.lang] ??= []);
            if (!list.includes(n)) list.push(n);
          }
        }
        url = data.has_more ? (data.next_page ?? null) : null;
      }
      return out;
    })().catch(() => null);
    names.set(name, p);
  }
  return p;
}

/** The pictures fetched this session by URL, with their files' SHA-256 (the visual check's key for them), the most
 * recent PICTURES_KEPT: the cards of a scan often share their twins. A failed fetch isn't kept. */
const PICTURES_KEPT = 200;
const fetched = new Map<string, Promise<{ blob: Blob; key: string } | null>>();

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

/** A print's Scryfall 'large' picture (672 × 936) and its file's SHA-256, or null. */
async function picture(hit: CardMatch, fetchFn: typeof fetch = fetch): Promise<{ bitmap: ImageBitmap; key: string } | null> {
  const id = hit.scryfallId;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const url = `https://cards.scryfall.io/large/${hit.back ? 'back' : 'front'}/${id[0]}/${id[1]}/${id}.jpg`;
  let file = fetched.get(url);
  if (file) {
    // The most recently used last.
    fetched.delete(url);
    fetched.set(url, file);
  } else {
    const p = (async () => {
      const res = (await scryfall.add(() => fetchFn(url))) as Response;
      if (!res.ok) return null;
      const blob = await res.blob();
      return { blob, key: hex(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())) };
    })().catch(() => null);
    file = p;
    fetched.set(url, p);
    void p.then((r) => {
      if (!r && fetched.get(url) === p) fetched.delete(url);
    });
    while (fetched.size > PICTURES_KEPT) fetched.delete(fetched.keys().next().value!);
  }
  const f = await file;
  if (!f) return null;
  try {
    return { bitmap: await createImageBitmap(f.blob), key: f.key };
  } catch {
    return null;
  }
}

/** The OCR models in the engine, loaded on first use from the installed files. */
export class TextModels {
  private loaded = new Map<TextModelName, Promise<void>>();
  private dicts: Promise<Record<string, string[]>> | null = null;

  constructor(
    private readonly engine: ScannerEngine,
    private readonly installed: Installed,
    /** Where the OCR models run (a developer choice while measuring). */
    readonly prefer: 'webgpu' | 'wasm' = 'webgpu',
  ) {}

  /** The installed files have the OCR models (the detector and Latin recognizer at least). */
  get available(): boolean {
    return hasOcr(this.installed);
  }

  /** Loads the detector and Latin recognizer and compiles their usual shapes (in the background, on page open). */
  warm(): Promise<void> {
    this.warming ??= (async () => {
      await this.ensure('det');
      await this.ensure('latin');
      await this.engine.call({ type: 'warmText', model: 'latin', widths: [480, 960, 1280, 1600] });
    })().catch(() => undefined);
    return this.warming;
  }

  private warming: Promise<void> | null = null;

  /** The installed files have the marks model. */
  get hasMarks(): boolean {
    return hasMarks(this.installed);
  }

  /** The installed marks model's version (from v2 it tells a covered corner). */
  get marksVersion(): number {
    return marksVersion(this.installed);
  }

  private marks: Promise<boolean> | null = null;

  /** Loads the marks model on first use: false when it isn't installed or fails to load (the check goes on without it). */
  ensureMarks(): Promise<boolean> {
    if (!this.hasMarks) return Promise.resolve(false);
    this.marks ??= (async () => {
      const bytes = await ensureFile(this.installed, MARKS_ROLE);
      await this.engine.call({ type: 'loadMarksModel', bytes, prefer: this.prefer }, [bytes]);
      return true;
    })().catch((e) => {
      console.error('Scanner: the marks model could not be loaded', e);
      return false;
    });
    return this.marks;
  }

  ensure(name: TextModelName): Promise<void> {
    let p = this.loaded.get(name);
    if (!p) {
      p = (async () => {
        const bytes = await ensureFile(this.installed, ROLE[name]);
        let chars: string[] | undefined;
        if (name !== 'det') {
          this.dicts ??= ensureFile(this.installed, 'ocrDicts').then((b) => JSON.parse(new TextDecoder().decode(b)) as Record<string, string[]>);
          chars = (await this.dicts)[name];
        }
        await this.engine.call({ type: 'loadTextModel', name, bytes, chars, prefer: this.prefer }, [bytes]);
      })();
      p.catch(() => this.loaded.delete(name));
      this.loaded.set(name, p);
    }
    return p;
  }
}

/** A hit with its print's marks (undefined: unknown, left out). */
const withMarks = (h: CardMatch, marks: number | undefined): CardMatch => (marks === undefined ? h : ({ ...h, marks } as CardMatch));
const withYear = (h: CardMatch, year: number | undefined): CardMatch => (year === undefined ? h : ({ ...h, year } as CardMatch));

/** The card's corners the right way up for the cut-out (the search matched it turned when `turned`). */
const upright = (quad: Quad, turned: boolean): Quad => (turned ? [quad[2], quad[3], quad[0], quad[1]] : quad);

let nextDetail = 1;

/** The search's result the other way up: its top 20 (`other`) in their order, the card's own way kept as `other`. */
function otherWayResult(result: MethodResult, other: CardMatch[], own: CardMatch[]): MethodResult {
  const top = other.slice(0, 5);
  return { candidates: top, more: other, margin: nameMargin(top.map((h, index) => ({ index, score: h.score })), (i) => top[i].name), turned: !result.turned, other: own };
}

/**
 * Checks one card of a photo loaded in the engine: its way up when its text reads the other way (name-check.ts
 * otherWay), its name, when the card's text names another of `result.more` (name-check.ts), its print among that
 * name's same-art candidates, and its language. Returns the reordered result (the pick first), what was decided, and
 * when the card was taken the other way up, the search's result that way (`way`: the card's result from then on).
 */
export async function checkCard(
  engine: ScannerEngine,
  models: TextModels,
  photoId: string,
  quad: Quad,
  result: MethodResult,
  opts: {
    prints: boolean;
    language: boolean;
    marksOf?: (h: CardMatch) => number | undefined;
    yearOf?: (h: CardMatch) => number | undefined;
    /** Called as the card starts on its candidates' pictures (downloads, then the visual check on the workers). */
    onPictures?: () => void;
  },
): Promise<{ result: MethodResult; check: CardCheck; way?: MethodResult }> {
  const t0 = performance.now();
  // Hits stored before the prints file had marks or years get them from the open index (a scan made before 2026-12).
  const stored = result.more ?? result.candidates;
  const fill = (h: CardMatch) => {
    const x = h as CardMatch & { marks?: number; year?: number };
    const m = x.marks === undefined && opts.marksOf ? withMarks(h, opts.marksOf(h)) : h;
    return x.year === undefined && opts.yearOf ? withYear(m, opts.yearOf(h)) : m;
  };
  let hits = opts.marksOf || opts.yearOf ? stored.map(fill) : stored;
  let detailId = `d${nextDetail++}`;
  // Every cut-out made (the card's, and turned when it's read the other way up): released at the end.
  const details = [detailId];
  let way: MethodResult | undefined;
  const check: CardCheck = { ms: 0, times: {} };
  let t = performance.now();
  const lap = (k: string) => {
    const now = performance.now();
    check.times[k] = Math.round((check.times[k] ?? 0) + now - t);
    t = now;
  };
  let pick = 0;
  await engine.call({ type: 'cardDetail', photoId, detailId, quad: upright(quad, result.turned) });
  lap('cutOut');
  try {
    await models.ensure('det');
    await models.ensure('latin');
    lap('models');
    // The text read in stages (language.ts): first the bottom band and the type line's area.
    const textOf = async (id: string) => {
      const state: TextState = { boxes: (await engine.call({ type: 'findText', detailId: id })).boxes, lines: new Map() };
      lap('find');
      const readLatin = async (idx: number[]) => {
        const todo = [...new Set(idx)].sort((a, b) => a - b).filter((i) => !state.lines.has(i));
        if (!todo.length) return;
        const r = await engine.call({ type: 'readText', detailId: id, model: 'latin', lines: todo });
        todo.forEach((i, k) => state.lines.set(i, r.lines[k]));
      };
      await readLatin(boxesWhere(state, stageFirst));
      lap('read');
      return { id, state, readLatin };
    };
    let { state, readLatin } = await textOf(detailId);
    if (opts.prints) {
      // Read the other way up when its name line fits none of the names found, taken that way when it fits one there.
      const other = result.other && (opts.marksOf || opts.yearOf ? result.other.map(fill) : result.other);
      const turned = await otherWay(hits, state, readLatin, other, async () => {
        const id = `d${nextDetail++}`;
        details.push(id);
        await engine.call({ type: 'cardDetail', photoId, detailId: id, quad: upright(quad, !result.turned) });
        return textOf(id);
      });
      lap('way');
      if (turned && other) {
        ({ id: detailId, state, readLatin } = turned);
        way = otherWayResult(result, other, stored);
        hits = other;
        check.flipped = true;
      }
    }
    // The marks (a small model, on the cut-out): the print and the finish use them.
    let marks: MarksRead | null = null;
    if (models.hasMarks) {
      // With the prints' years, 3 + the marks model's version (v2: 5), else 3: read again once a newer one is at hand.
      check.v = checkVersion(!!opts.yearOf, models.marksVersion);
      if (!marksMatter(hits, nameSure(hits))) {
        // A sure name, the only print with its artwork, its finish not in doubt: the same decisions without them.
        check.marksSkipped = true;
      } else {
        if (await models.ensureMarks()) {
          try {
            const { ms: _ms, ...m } = await engine.call({ type: 'readMarks', detailId });
            marks = m;
          } catch (e) {
            console.error('Scanner: reading the marks failed', e);
          }
        }
        check.marks = marks;
        lap('marks');
      }
    }
    // The hits the print is chosen among: the name read on the card first. `orig` maps them back to `more`.
    let named = { hits: [...hits], orig: hits.map((_, i) => i) };
    if (opts.prints) {
      const n = await checkName(hits, state, readLatin);
      lap('name');
      if (n) {
        check.name = n;
        named = nameFirst(hits, n.pick);
      }
    }
    // The bottom line read again, enlarged, when no number was read on it: for the print and the finish, when it can
    // change them (print-check.ts againMatters).
    if ((opts.prints || check.v) && readAgain(linesOf(state)) && againMatters(named.hits, marks, opts.prints)) {
      check.again = (await engine.call({ type: 'readBottomAgain', detailId })).lines;
      lap('again');
    }
    const printLines = () => [...linesOf(state), ...(check.again ?? [])];
    if (opts.prints) {
      const b = beforeVisual(named.hits, printLines(), marks);
      let d = b.decided;
      if (!d) {
        const pool = b.pool.slice(0, MAX_PICTURES);
        opts.onPictures?.();
        const pics = await Promise.all(pool.map((i) => picture(named.hits[i])));
        const used = pool.filter((_, k) => pics[k]);
        const got = pics.filter((x): x is { bitmap: ImageBitmap; key: string } => !!x);
        const bitmaps = got.map((x) => x.bitmap);
        lap('pictures');
        let visual: { winner: number | null; margin: number } | null = null;
        if (bitmaps.length >= 2) visual = await engine.call({ type: 'checkPrint', detailId, pictures: bitmaps, keys: got.map((x) => x.key) }, bitmaps);
        else bitmaps.forEach((x) => x.close());
        lap('visual');
        d = afterVisual(b.pool, b.narrowed, used, visual, b.read, b);
      }
      pick = named.orig[d.pick];
      check.print = { ...d, pick, ...(d.kept ? { kept: d.kept.map((i) => named.orig[i]) } : {}) };
    }
    if (check.v) {
      // The finish the marks give (the ★ or • counts when the modern line was seen).
      const cands = candidates(named.hits);
      check.lineSeen = cornerSeen(marks, bottomSeen((cands.length ? cands : [0]).map((i) => named.hits[i]), printLines())).lineSeen;
      check.finish = finishOf(hits[pick], marks, check.lineSeen);
    }
    if (opts.language) {
      const chosen = hits[pick];
      const sets = [...new Set([chosen, ...candidates(named.hits).map((i) => named.hits[i])].flatMap((h) => printedCodes(h)))];
      check.language = await languageOf(state, {
        sets,
        name: chosen?.name ?? null,
        deps: {
          readLatin,
          otherScripts: () =>
            otherScripts(state.boxes, async (model, idx) => {
              await models.ensure(model);
              return (await engine.call({ type: 'readText', detailId, model, lines: idx })).lines;
            }),
          printedNames,
        },
      });
      lap('language');
    }
    check.lines = linesOf(state);
  } finally {
    await Promise.all(details.map((id) => engine.call({ type: 'releaseDetail', detailId: id }).catch(() => undefined)));
    check.ms = performance.now() - t0;
  }
  const chosen = hits[pick];
  const candidatesOut = [chosen, ...hits.filter((_, i) => i !== pick)].slice(0, 5);
  // The top 20 with the marks filled in (an older scan's), so the finish can be worked out again for any of them.
  const base = way ?? result;
  return { result: { ...base, ...(base.more ? { more: hits } : {}), candidates: candidatesOut }, check, ...(way ? { way } : {}) };
}
