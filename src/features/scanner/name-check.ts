/**
 * The name read on the card: when the search's top name isn't sure, another name of its top 20 that the card's own
 * text names takes its place, before the print check. The same rules as the trainer's trainer/verify.py
 * (`check_name`; `python -m trainer verify names` measures them and writes the test cases):
 * - 'code': the bottom line shows the set code and number of another name's print, and none of the top name's;
 *   the number alone isn't enough ('8/281' on an Island is Arcane Denial's ARC #8);
 * - 'name line': else, the name line reads another name (at least NAME_LEAST alike, NAME_LEAD more than the top
 *   name); the name line is read only then.
 * Either way, the other name's best print scores within NAME_GAP of the top.
 * Measured on the labelled photos (2026-11-30): 1 scored card fixed (a foil in a toploader), 4 of the mostly
 * hidden cards fixed, none broken.
 */
import { boxesWhere, linesOf, nameText, similarity, stageName, type TextState } from './language';
import type { CardMatch } from './pipeline';
import { readBottom, shows } from './print-check';
import type { TextLineRead } from './protocol';

/**
 * Limits on the best score (and its lead over the next other name), for the tuned recognizer: from the 19 test
 * photos (2026-11-20), every right card but one is "sure", and the shapes that span two cards or double a card score
 * below 0.55. (The search's confidence, pipeline.ts, uses them too.)
 */
export const NAME_LIMITS = { sure: 0.6, margin: 0.08, review: 0.4 };
/** The other name's best print scores at most this far below the top one. */
export const NAME_GAP = 0.1;
/** The name line: at least this alike the other name, and this much more than the top name. */
export const NAME_LEAST = 0.8;
export const NAME_LEAD = 0.15;

export interface NameDecision {
  /** Index into the search's top 20 (`more`) of the print whose name was read. */
  pick: number;
  how: 'code' | 'name line';
  /** What was read: the bottom line's text, or the name line. */
  read: string;
}

/** A sure name: its score is at least NAME_LIMITS.sure, NAME_LIMITS.margin ahead of the first other name of the top 20. */
export function nameSure(hits: readonly CardMatch[]): boolean {
  const top = hits[0];
  if (!top) return false;
  const other = hits.find((h) => h.name !== top.name);
  return top.score >= NAME_LIMITS.sure && (other ? top.score - other.score : 1) >= NAME_LIMITS.margin;
}

/** The best print of another name whose set code and number the bottom line shows, when it shows none of the top
 * name's prints and names only one other name (index into hits). */
export function nameByCode(hits: readonly CardMatch[], lines: readonly TextLineRead[]): number | null {
  const bottom = readBottom(lines);
  const top = hits[0];
  if (hits.some((h) => h.name === top.name && shows(h, bottom))) return null;
  const ks = hits.flatMap((h, k) => (h.name !== top.name && h.score >= top.score - NAME_GAP && shows(h, bottom) ? [k] : []));
  return ks.length && new Set(ks.map((k) => hits[k].name)).size === 1 ? ks[0] : null;
}

/** The names a print's name line can show: its whole name, and its face's ("A // B": A, or B on a back face). */
const faceNames = (h: CardMatch): string[] => {
  const parts = h.name.split(' // ');
  return [h.name, h.back ? parts[parts.length - 1] : parts[0]];
};

/** The best print of the name the name line reads, when it isn't the top name and reads clearly (index into hits). */
export function nameByLine(hits: readonly CardMatch[], text: string | null): number | null {
  if (!text) return null;
  const sims = new Map<string, number>();
  for (const h of hits) sims.set(h.name, Math.max(sims.get(h.name) ?? 0, ...faceNames(h).map((n) => similarity(text, n))));
  const top = hits[0];
  let best = top.name;
  let most = -1;
  for (const [name, s] of sims) {
    if (s > most) {
      best = name;
      most = s;
    }
  }
  if (best === top.name || most < NAME_LEAST || most - (sims.get(top.name) ?? 0) < NAME_LEAD) return null;
  const k = hits.findIndex((h) => h.name === best && h.score >= top.score - NAME_GAP);
  return k >= 0 ? k : null;
}

/**
 * Another top-20 name the card's text names, or null. Only when the top name isn't sure: the bottom line (read in
 * the first stage) first, then the name line (read with `readLatin` only then).
 */
export async function checkName(hits: readonly CardMatch[], state: TextState, readLatin: (idx: number[]) => Promise<void>): Promise<NameDecision | null> {
  if (hits.length < 2 || nameSure(hits)) return null;
  const k = nameByCode(hits, linesOf(state));
  if (k !== null) return { pick: k, how: 'code', read: readBottom(linesOf(state)).text };
  await readLatin(boxesWhere(state, stageName));
  const text = nameText(state, null);
  const j = nameByLine(hits, text);
  return j !== null && text ? { pick: j, how: 'name line', read: text } : null;
}

/** How well the name line read fits a name of `hits`: its best likeness, 0 without a name line. */
export function nameFit(hits: readonly CardMatch[], text: string | null): number {
  if (!text) return 0;
  let best = 0;
  for (const h of hits) for (const n of faceNames(h)) best = Math.max(best, similarity(text, n));
  return best;
}

/**
 * The card's way up from its text (the trainer's `other_way`, 2026-12-10). The search keeps the way up whose best hit
 * scores higher, and a glare can leave a card scoring low both ways: Guided Passage, taken upside down, its name never
 * read. When the name isn't sure and the name line read fits none of its top 20's names, the card is read the other
 * way up too (`readOther`: cut out turned, its first stage read); taken that way when its name line fits a name of that
 * way's top 20 (`other`, pipeline.ts keeps them). Null: as it is.
 */
export async function otherWay<T extends { state: TextState; readLatin: (idx: number[]) => Promise<void> }>(
  hits: readonly CardMatch[],
  state: TextState,
  readLatin: (idx: number[]) => Promise<void>,
  other: readonly CardMatch[] | undefined,
  readOther: () => Promise<T>,
): Promise<T | null> {
  if (!other?.length || hits.length < 2 || nameSure(hits)) return null;
  await readLatin(boxesWhere(state, stageName));
  if (nameFit(hits, nameText(state, null)) >= NAME_LEAST) return null;
  const o = await readOther();
  await o.readLatin(boxesWhere(o.state, stageName));
  return nameFit(other, nameText(o.state, null)) >= NAME_LEAST ? o : null;
}

/** The hits with the name read first (the others in their order), and each one's index in the given hits. */
export function nameFirst<T>(hits: readonly T[], pick: number | undefined): { hits: T[]; orig: number[] } {
  const orig = hits.map((_, i) => i);
  if (!pick) return { hits: [...hits], orig };
  const order = [pick, ...orig.filter((i) => i !== pick)];
  return { hits: order.map((i) => hits[i]), orig: order };
}
