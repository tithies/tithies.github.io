/**
 * Phase 3: the right print among same-art reprints. Pure rules, the same as the trainer's trainer/verify.py
 * (tithies-scanner-trainer repo), which measures them:
 * - candidates: the same-name, same-art prints among the search's top 20 (same face);
 * - the bottom line read decides when its number (and set code, when one is read) matches exactly one candidate;
 *   a number one digit off counts when the set code is read;
 * - then the marks (byMarks: the marks model's promo stamp, date stamp, serial number, The List's icon, the bottom
 *   line's ★ or •, the shooting star) keep only the prints that show what the card shows;
 * - otherwise the visual check (engine/print-visual.ts) overrides the search's pick only on a margin above TAU,
 *   or when the read or the marks ruled the pick out.
 */
import type { CardMatch } from './pipeline';
import type { MarksRead, TextLineRead } from './protocol';

/** The visual check's margin to override the search (the best on the trainer's train split). */
export const TAU = 0.04;
/** Pictures the visual check compares at most: 4 since 2026-12-10 (6 before; measured on the labelled photos, no card
 * changed right or wrong, and a card with many prints is checked in about half the time). The trainer's MAX_PICTURES. */
export const MAX_PICTURES = 4;

/** A collector number's digits without leading zeros ('0283' → '283', '38p' → '38', 'C13-29' → '29'). */
export function digits(cn: string): string {
  const m = /0*(\d+)\D*$/.exec(cn) ?? /0*(\d+)/.exec(cn);
  return m ? m[1] : cn;
}

/** What a print shows on its bottom line: [set code, number]. The List prints the original card's; promo sets
 * (p + a set code) print the main set's code. */
export function printed(p: Pick<CardMatch, 'set' | 'cn'>): [string, string] {
  const s = p.set.toUpperCase();
  const cn = String(p.cn);
  if (s === 'PLST' && cn.includes('-')) {
    const [orig, num] = cn.split(/-(.*)/s);
    return [orig.toUpperCase(), digits(num)];
  }
  if (s.length === 4 && s.startsWith('P')) return [s.slice(1), digits(cn)];
  return [s, digits(cn)];
}

/** "PRM": the code Wizards prints on many promos (Store Championships, Wizards Play Network, Love your LGS…) instead of
 * a set's. Scryfall files those prints under promo sets (PW21, PLG24…): a promo set's print may show it. */
export const PROMO_CODE = 'PRM';

/** A promo set's print: a code of 4 letters or more starting with P (The List aside). */
export const promoSet = (p: Pick<CardMatch, 'set'>): boolean => {
  const s = p.set.toLowerCase();
  return s.length >= 4 && s.startsWith('p') && s !== 'plst';
};

/** The set codes a print may show on its bottom line: its printed code, and PRM for a promo set's. */
export function printedCodes(p: Pick<CardMatch, 'set' | 'cn'>): string[] {
  const code = printed(p)[0];
  return promoSet(p) ? [code, PROMO_CODE] : [code];
}

export interface BottomRead {
  numbers: Set<string>;
  text: string;
  /** The year it shows (printedYear), if read. */
  year?: number;
  /** Numbers only read glued to a letter ('40S'): maybe cut short, so never one digit off (ocrAgrees). */
  cut?: Set<string>;
}

/** The first year that counts: 1993 starts the range most cards print ("1993–2012"), and read alone it's usually that
 * range with its end misread (the trainer's years.FIRST_YEAR). */
export const FIRST_YEAR = 1994;

/** Each of a year's four digits must be read at least this sure (when the line has its characters' confidences): the
 * copyright's tiny digits had their last digit misread on 6 of 220 years read, every one with a digit under 0.8, while
 * 180 of the 214 right ones had all four at 0.8 or more (the trainer's years.YEAR_DIGIT_CONF, 2026-12-04). */
export const YEAR_DIGIT_CONF = 0.8;

/** The year the bottom line shows ("™ & © 1993–2012 Wizards of the Coast": 2012), read anywhere on the bottom band (the
 * modern frame prints it on the right): the last year read, FIRST_YEAR to this year; an O, Q or D next to a digit is a
 * 0 ('2O12'). The trainer's years.printed_year. */
export function printedYear(lines: readonly TextLineRead[], last = new Date().getFullYear()): number | undefined {
  let best: number | undefined;
  for (const l of lines) {
    if (l.y < 0.86 || l.conf < 0.5) continue;
    const t = l.text.toUpperCase().replace(/(?<=[0-9])[OQD]|[OQD](?=[0-9])/g, '0');
    const chars = l.chars && l.chars.length === t.length ? l.chars : null;
    for (const m of t.matchAll(/(?<![0-9])(19\d\d|20\d\d)(?![0-9])/g)) {
      const y = Number(m[1]);
      if (y < FIRST_YEAR || y > last) continue;
      if (chars && Math.min(...chars.slice(m.index!, m.index! + 4)) < YEAR_DIGIT_CONF) continue;
      if (best === undefined || y > best) best = y;
    }
  }
  return best;
}

/** The numbers and text of the bottom line's left part (where the collector number and set code are), and its year. */
export function readBottom(lines: readonly TextLineRead[]): BottomRead {
  const numbers = new Set<string>();
  const whole = new Set<string>();
  const text: string[] = [];
  for (const l of lines) {
    if (l.y < 0.86 || l.conf < 0.5 || l.x > 0.55) continue;
    let t = l.text.toUpperCase();
    text.push(t);
    // A 4-digit number's leading 0 read as O, Q or D ('C Q199' for 'C 0199'), alone or after a rarity letter.
    t = t.replace(/(?<![A-Z0-9])([CURMLST]?)[OQD](?=\d{3}(?!\d))/g, '$10');
    // A rarity letter glued to a 4-digit number ('U0040') is split off; set codes such as C21 have 2 digits.
    t = t.replace(/(?<![A-Z0-9])([CURMLST])(?=\d{4}(?!\d))/g, '$1 ');
    for (const m of t.matchAll(/(©|@|\b(?:19|20)\d\d\b)|(?<![0-9A-Z])0*(\d{1,4})(?:\/\d{1,4})?(?!\d)/g)) {
      if (m[1] || m[2] === undefined) continue;
      if (/^(19|20)\d\d$/.test(m[0])) continue;
      numbers.add(m[2]);
      if (!/[A-Z]/.test(t[m.index! + m[0].length] ?? '')) whole.add(m[2]);
    }
  }
  const year = printedYear(lines);
  // Numbers only read glued to a letter ('40S' for '405'): maybe cut short, never taken as one digit off (ocrAgrees).
  const cut = new Set([...numbers].filter((n) => !whole.has(n)));
  return { numbers, text: text.join(' '), ...(year ? { year } : {}), ...(cut.size ? { cut } : {}) };
}

/** The bottom line is found and read a second time, enlarged (engine readBottomAgain), when the card's read finds no
 * number on it: a small card's number boxes are missed or merged at the card's size (trainer: verify.print_lines). Its
 * lines are added to the card's for the print and the finish. */
export const readAgain = (lines: readonly TextLineRead[]) => readBottom(lines).numbers.size === 0;

/**
 * Whether that second read can change anything for a card, else it's skipped (about half a second): only when its print
 * is chosen among two or more same-art candidates (`prints`: the print is checked), or when the finish takes `lineSeen`
 * from the lines (marks read without their own "seen": marks v1). With one candidate the print is that one whatever the
 * lines say; from marks v2 on, `lineSeen` is the marks' "seen"; without marks, no finish reads it (finishOf). The
 * language never reads it, and it isn't stored. `hits`: the hits the print is chosen among (the name read first).
 */
export const againMatters = (hits: readonly CardMatch[], marks: MarksRead | null | undefined, prints: boolean): boolean =>
  (prints && candidates(hits).length >= 2) || (!!marks && marks.seen === undefined);

const oneOff = (a: string, b: string) => a.length === b.length && [...a].filter((c, i) => c !== b[i]).length === 1;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A set code at a word's start in the bottom line's text (letters and digits only). */
export const codeIn = (code: string, text: string) => new RegExp(`(?<![A-Z0-9])${escape(code)}`).test(text);

/** The bottom line shows this print's number and its set code (at a word's start). */
export function shows(p: Pick<CardMatch, 'set' | 'cn'>, bottom: BottomRead): boolean {
  const t = bottom.text.replace(/[^A-Z0-9]/g, ' ');
  return bottom.numbers.has(printed(p)[1]) && printedCodes(p).some((c) => codeIn(c, t));
}

/** The candidates (indices into `cands`) the bottom line agrees with: their number read, and their set code too
 * when one of them has it in the text. With no exact number: one whose set code was read and number is one digit off
 * (a number read glued to a letter may be cut short: Geistlight Snare's '405' read '40S', one off VOW #60's). */
export function ocrAgrees(cands: readonly Pick<CardMatch, 'set' | 'cn'>[], bottom: BottomRead): number[] {
  const t = bottom.text.replace(/[^A-Z0-9]/g, ' ');
  const hasSet = (i: number) => printedCodes(cands[i]).some((c) => codeIn(c, t));
  const all = cands.map((_, i) => i);
  const byNum = all.filter((i) => bottom.numbers.has(printed(cands[i])[1]));
  if (!byNum.length) {
    const near = all.filter((i) => hasSet(i) && [...bottom.numbers].some((n) => !bottom.cut?.has(n) && oneOff(printed(cands[i])[1], n)));
    return near.length === 1 ? near : [];
  }
  const withSet = byNum.filter(hasSet);
  return withSet.length ? withSet : byNum;
}

/** Indices into `hits` of the same-name, same-art prints (same face) among the first 20, best first. */
export function candidates(hits: readonly CardMatch[], k = 20): number[] {
  if (!hits.length) return [];
  const best = hits[0];
  const art = (h: CardMatch) => (h as CardMatch & { art?: number }).art;
  const out: number[] = [];
  const seen = new Set<string>();
  hits.slice(0, k).forEach((h, i) => {
    const key = `${h.scryfallId}|${h.back ? 1 : 0}`;
    if (h.name === best.name && art(h) === art(best) && !!h.back === !!best.back && !seen.has(key)) {
      seen.add(key);
      out.push(i);
    }
  });
  return out;
}

export type PrintHow =
  | 'only print'
  | 'read'
  | 'read + checked'
  | 'checked'
  | 'checked: kept'
  | 'unsure'
  | 'search'
  | 'no pictures'
  | 'marked'
  | 'read + marked'
  | 'marked + checked'
  | 'year'
  | 'read + year';

export interface PrintDecision {
  /** Index into the hits of the print chosen. */
  pick: number;
  how: PrintHow;
  /** The numbers, text and year read on the bottom line. */
  read?: { numbers: string[]; text: string; year?: number };
  margin?: number;
  /** The prints left after the read and the marks (indices into the hits): "twin" counts only those. */
  kept?: number[];
  /** What the marks decided ("stamp seen", "no list", "★ read"…). */
  marks?: string[];
  /** A mark contradicted every print left (it was then ignored): the card is to review. */
  conflict?: boolean;
}

// ------------------------------------------------------------------ the marks (2026-12)

/** What a print shows that its same-art twins may not: the prints file's marks bitmask (the trainer's
 * scryfall.marks_of). other: a promo whose mark isn't known; line: the ★/• bottom line (the 2015 frame); shoot: its
 * foils show the shooting star; treatment: a foil treatment (halo, surge…: a sheen, no mark). */
export const MARK = { stamp: 1, date: 2, list: 4, serial: 8, other: 16, line: 32, shoot: 64, treatment: 128 } as const;
/** A mark counts as seen at or above SEEN, as absent at or below ABSENT; between them it decides nothing (the trainer's). */
export const SEEN = { stamp: 0.9, date: 0.9, serial: 0.9, list: 0.9, shoot: 0.9 };
export const ABSENT = { stamp: 0.1, date: 0.1, serial: 0.1, list: 0.1, shoot: 0.1 };
/** The ★ or the • read on the bottom line. */
// 0.95 since marks v3 (2026-12-09): its two wrong reads on the labelled photos were at 0.917 and 0.925 (Xantcha's • read
// ★ on a macro photo, Vandalblast's soft ★ read •); at 0.95 none is left, 2 right reads become unread (trainer: verify.LINE_SURE).
export const LINE_SURE = 0.95;

type Hit = CardMatch & { finishes?: number; marks?: number; year?: number };
const marksOf = (h: CardMatch) => (h as Hit).marks ?? 0;
/** The year the print shows (the prints file's year column: 0 or none, unknown). */
export const yearOf = (h: CardMatch) => (h as Hit).year ?? 0;
export type Finish = 'nonfoil' | 'foil' | 'etched';
const FINISH_BIT: Record<Finish, number> = { nonfoil: 1, foil: 2, etched: 4 };
/** A print's finishes from the index's bits; none known: all three. */
export function hitFinishes(h: CardMatch): Finish[] {
  const f = (h as Hit).finishes ?? 0;
  const out = (Object.keys(FINISH_BIT) as Finish[]).filter((n) => f & FINISH_BIT[n]);
  return out.length ? out : ['nonfoil', 'foil', 'etched'];
}

/** A candidate's printed set code was read on the bottom line: the modern collector line is there and seen, with its
 * ★ or • and The List's icon beside it (old frames print their number alone, at the bottom right). */
export function codeRead(cands: readonly Pick<CardMatch, 'set' | 'cn'>[], bottom: BottomRead): boolean {
  const t = bottom.text.replace(/[^A-Z0-9]/g, ' ');
  return cands.some((c) => printedCodes(c).some((code) => codeIn(code, t)));
}

/** The bottom line's foil mark as read: 'dot', 'star', or null (not sure, or the corner not seen: a finger there reads
 * as anything, so it counts only when the line itself was read, `lineSeen`). */
export function lineRead(marks: MarksRead | null | undefined, lineSeen: boolean): 'dot' | 'star' | null {
  if (!marks || !lineSeen) return null;
  const l = marks.line;
  const k = l.indexOf(Math.max(...l));
  return l[k] >= LINE_SURE ? ((['dot', 'star', null] as const)[k] ?? null) : null;
}

/**
 * The prints the marks leave (indices into `hits`), what decided, and whether a mark contradicted every print (it is
 * then ignored). A mark counts only when a print of the pool carries it; seen keeps the prints carrying it (and promos
 * whose mark isn't known), absent drops them. The List's icon counts as absent only when a set code was read
 * (`bottomRead`); the ★ or • only between prints that all have the modern line (`lineSeen`: its number or set code
 * read); the shooting star only when seen.
 */
export function byMarks(hits: readonly CardMatch[], pool: readonly number[], marks: MarksRead, bottomRead: boolean, lineSeen: boolean): { kept: number[]; used: string[]; conflict: boolean } {
  let keep = [...pool];
  const used: string[] = [];
  let conflict = false;
  const m = (i: number) => marksOf(hits[i]);
  const apply = (next: number[], what: string) => {
    if (!next.length) conflict = true;
    else if (next.length < keep.length) {
      keep = next;
      used.push(what);
    }
  };
  for (const [head, bit] of [['stamp', MARK.stamp], ['date', MARK.date], ['serial', MARK.serial], ['list', MARK.list]] as const) {
    if (!keep.some((i) => m(i) & bit)) continue;
    const p = marks[head];
    if (p >= SEEN[head]) apply(keep.filter((i) => m(i) & (bit | MARK.other)), `${head} seen`);
    else if (p <= ABSENT[head] && (head !== 'list' || bottomRead)) apply(keep.filter((i) => !(m(i) & bit)), `no ${head}`);
  }
  const line = keep.every((i) => m(i) & MARK.line) ? lineRead(marks, lineSeen) : null;
  if (line === 'star') apply(keep.filter((i) => hitFinishes(hits[i]).some((f) => f !== 'nonfoil')), '★ read');
  else if (line === 'dot') apply(keep.filter((i) => hitFinishes(hits[i]).includes('nonfoil')), '• read');
  if (marks.shoot >= SEEN.shoot && keep.some((i) => m(i) & MARK.shoot)) apply(keep.filter((i) => m(i) & MARK.shoot && hitFinishes(hits[i]).includes('foil')), 'shooting star seen');
  return { kept: keep, used, conflict };
}

/**
 * Whether the marks can change anything for a card; else their reading is skipped (about 0.2 s a card) and the card is
 * decided the same. They matter when its name may change (not sure: the name read on the card could pick another), it
 * has other same-art prints among the top 20, or its print is sold in several finishes and shows a foil mark (the ★
 * line, the shooting star). `hits`: the search's top 20, with their prints' marks (unknown marks: read).
 */
export function marksMatter(hits: readonly CardMatch[], nameIsSure: boolean): boolean {
  const top = hits[0];
  if (!top || !nameIsSure || (top as Hit).marks === undefined) return true;
  if (candidates(hits).length >= 2) return true;
  return hitFinishes(top).length > 1 && !!(marksOf(top) & (MARK.line | MARK.shoot));
}

export type FinishHow = 'only finish' | '★ read' | '• read' | 'shooting star seen' | 'no shooting star' | 'unread' | 'default';

/** The copy's finish from its marks, for a print: null with 'unread' when the print is sold in several finishes and
 * shows a foil mark (the ★ line, or the shooting star on its foils) that wasn't read (the user's choice: the card is
 * then to review). */
export function finishOf(h: CardMatch, marks: MarksRead | null | undefined, lineSeen: boolean): { finish: Finish | null; how: FinishHow } {
  const options = hitFinishes(h);
  if (options.length === 1) return { finish: options[0], how: 'only finish' };
  const m = marksOf(h);
  const line = m & MARK.line ? lineRead(marks, lineSeen) : null;
  if (line === 'star') return { finish: options.includes('foil') ? 'foil' : 'etched', how: '★ read' };
  if (line === 'dot' && options.includes('nonfoil')) return { finish: 'nonfoil', how: '• read' };
  if (marks && m & MARK.shoot && marks.shoot >= SEEN.shoot && options.includes('foil')) return { finish: 'foil', how: 'shooting star seen' };
  // No shooting star on a print whose foils show one, the corner in view: non-foil (marks v2 only, which saw all 12 real
  // old-frame foils' stars on the labelled photos; v1 missed half; trainer: verify.NO_SHOOT_NONFOIL, 2026-12-08).
  if (marks?.seen !== undefined && marks.seen >= CORNER_SEEN && m & MARK.shoot && marks.shoot <= ABSENT.shoot && options.includes('nonfoil')) return { finish: 'nonfoil', how: 'no shooting star' };
  if (m & (MARK.line | MARK.shoot)) return { finish: null, how: 'unread' };
  return { finish: options[0], how: 'default' };
}

/** Marks v2's "seen" (its sixth output, 2026-12-08): under this, a finger or another card covers the bottom-left corner. */
export const CORNER_SEEN = 0.9;
/** The marks model saw the bottom-left corner covered (v2 on; never with v1, which can't tell). */
export const cornerCovered = (marks: MarksRead | null | undefined): boolean => marks?.seen !== undefined && marks.seen < CORNER_SEEN;

/**
 * What the marks may use of the bottom corner (trainer: verify.corner_seen, SEEN_RULE "line", 2026-12-08): the ★ or •
 * counts when marks v2 sees the corner (`seen`), whatever the text read; The List's icon's absence still only when a
 * set code was read (v2 misses some List icons outright). Without `seen` (v1): the text read for both (bottomSeen).
 */
export function cornerSeen(marks: MarksRead | null | undefined, seen: { bottomRead: boolean; lineSeen: boolean }): { bottomRead: boolean; lineSeen: boolean } {
  if (marks?.seen === undefined) return seen;
  return { bottomRead: seen.bottomRead, lineSeen: marks.seen >= CORNER_SEEN };
}

/** What the bottom line shows for the marks: a set code read (`bottomRead`), and the modern line seen (`lineSeen`: its
 * number or set code). `cands`: the prints the card may be (its same-art candidates, else its best match). */
export function bottomSeen(cands: readonly Pick<CardMatch, 'set' | 'cn'>[], lines: readonly TextLineRead[] | null): { bottomRead: boolean; lineSeen: boolean } {
  if (!lines) return { bottomRead: false, lineSeen: false };
  const bottom = readBottom(lines);
  const bottomRead = codeRead(cands, bottom);
  return { bottomRead, lineSeen: bottomRead || bottom.numbers.size > 0 };
}

// ------------------------------------------------------------------ the steps

export interface BeforeVisual {
  decided?: PrintDecision;
  pool: number[];
  narrowed: boolean;
  read?: PrintDecision['read'];
  /** The pool the bottom line's read left (before the marks). */
  readPool?: number[];
  /** The marks narrowed the pool. */
  marked?: boolean;
  marks?: string[];
  conflict?: boolean;
}

/** The prints of `base` (indices into hits) the year read leaves: those with that year or none known; null when no
 * print shows it or it rules none out (the trainer's check_print). */
export function keptByYear(base: readonly number[], hits: readonly CardMatch[], year: number): number[] | null {
  if (!base.some((i) => yearOf(hits[i]) === year)) return null;
  const kept = base.filter((i) => yearOf(hits[i]) === year || !yearOf(hits[i]));
  return kept.length < base.length ? kept : null;
}

/** The pool the visual check compares (indices into hits), after the bottom line's read and the marks (when read, on
 * a front face); or a decision already. */
export function beforeVisual(hits: readonly CardMatch[], lines: readonly TextLineRead[] | null, marks?: MarksRead | null): BeforeVisual {
  const cands = candidates(hits);
  if (cands.length < 2) return { decided: { pick: 0, how: 'only print' }, pool: [], narrowed: false };
  let pool = cands;
  let narrowed = false;
  let read: PrintDecision['read'];
  let seen = { bottomRead: false, lineSeen: false };
  if (lines) {
    const bottom = readBottom(lines);
    read = { numbers: [...bottom.numbers].sort(), text: bottom.text, ...(bottom.year ? { year: bottom.year } : {}) };
    const agree = ocrAgrees(cands.map((i) => hits[i]), bottom).map((k) => cands[k]);
    if (agree.length === 1) return { decided: { pick: agree[0], how: 'read', read }, pool: [], narrowed: true, read };
    // The year read keeps the prints that show it (and those whose year isn't known), when it rules some out.
    const byYear = bottom.year ? keptByYear(agree.length ? agree : cands, hits, bottom.year) : null;
    if (byYear?.length === 1) return { decided: { pick: byYear[0], how: agree.length ? 'read + year' : 'year', read }, pool: [], narrowed: true, read };
    if (byYear) {
      pool = byYear;
      narrowed = true;
    } else if (agree.length > 1) {
      pool = agree;
      narrowed = true;
    }
    const bottomRead = codeRead(cands.map((i) => hits[i]), bottom);
    seen = { bottomRead, lineSeen: bottomRead || bottom.numbers.size > 0 };
  }
  if (!marks || hits[0]?.back) return { pool, narrowed, read, readPool: pool };
  const readPool = pool;
  const corner = cornerSeen(marks, seen);
  const r = byMarks(hits, pool, marks, corner.bottomRead, corner.lineSeen);
  const extra = { marks: r.used, conflict: r.conflict || undefined };
  if (r.kept.length === 1) return { decided: { pick: r.kept[0], how: narrowed ? 'read + marked' : 'marked', read, kept: r.kept, ...extra }, pool: [], narrowed: true, read, readPool, ...extra };
  const marked = r.kept.length < pool.length;
  return { pool: r.kept, narrowed: narrowed || marked, read, readPool, marked, ...extra };
}

/**
 * The decision after the visual check. `used`: the pool's candidates whose picture was compared (at most
 * MAX_PICTURES, in pool order); `visual.winner` indexes `used`; null when fewer than 2 pictures were there.
 * `before`: beforeVisual's pool and what narrowed it.
 */
export function afterVisual(pool: readonly number[], narrowed: boolean, used: readonly number[], visual: { winner: number | null; margin: number } | null, read?: PrintDecision['read'], before?: Pick<BeforeVisual, 'readPool' | 'marked' | 'marks' | 'conflict'>): PrintDecision {
  const pick = 0;
  const extra = { kept: [...pool], ...(before?.marks ? { marks: before.marks } : {}), ...(before?.conflict ? { conflict: true } : {}) };
  if (!visual || used.length < 2) return { pick, how: 'no pictures', read, ...extra };
  if (visual.winner === null) return { pick: pool[0], how: 'unsure', read, ...extra };
  const w = used[visual.winner];
  // The read or the marks ruled the search's pick out: the best of the pool they left.
  if (narrowed && !pool.includes(pick)) {
    const how = before?.marked && before.readPool?.includes(pick) ? 'marked + checked' : 'read + checked';
    return { pick: w, how, margin: visual.margin, read, ...extra };
  }
  if (w !== pick && visual.margin > TAU) return { pick: w, how: 'checked', margin: visual.margin, read, ...extra };
  return { pick, how: w === pick ? 'checked: kept' : 'unsure', margin: visual.margin, read, ...extra };
}
