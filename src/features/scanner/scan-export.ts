/**
 * What each scanned card says, once the user's corrections and the checks are applied: its print, language, finish
 * and how sure it is; and the session's cards as export items (lib/export), one per card. The export merges the same
 * print, finish and language into one line with a quantity.
 */
import type { Finish } from '@/lib/cards/types';
import type { ExportItem } from '@/lib/export/types';
import { sameName } from './labels';
import { nameFirst } from './name-check';
import { confidence, type CardMatch, type Confidence, type MethodResult } from './pipeline';
import { candidates, type PrintDecision, type PrintHow } from './print-check';
import type { PrintInfo } from './reference';
import { needsCheck } from './scan-queue';
import type { StoredCard, StoredPhoto } from './scan-session';

/** The finishes bitmask of the every-print index (index-file.ts): 1 non-foil, 2 foil, 4 etched (8 glossy is a kind of non-foil). */
const FINISH_BITS: [Finish, number][] = [
  ['nonFoil', 1],
  ['foil', 2],
  ['etched', 4],
];

type PrintRow = CardMatch & { finishes?: number; art?: number };

/** The finishes a print exists in (every finish when the print doesn't say). */
export function finishesOf(p: PrintRow | undefined): Finish[] {
  const bits = p?.finishes;
  if (!bits) return ['nonFoil', 'foil', 'etched'];
  const out = FINISH_BITS.filter(([, b]) => bits & b).map(([f]) => f);
  return out.length ? out : ['nonFoil'];
}

/** Non-foil, unless the print exists only in foil (or only etched). */
export const defaultFinish = (p: PrintRow | undefined): Finish => finishesOf(p)[0];

/** The print the card is taken for: the user's pick, else the check's (its print, else the name it read), else the search's best. */
export function chosenPrint(c: StoredCard): PrintRow | undefined {
  if (c.edit?.print) return c.edit.print;
  const pick = c.check?.print?.pick ?? c.check?.name?.pick;
  if (pick !== undefined) return (c.result.more ?? c.result.candidates)[pick] ?? c.result.candidates[0];
  return c.result.candidates[0];
}

/** Scryfall language code: the user's, else the one read on the card, else English. */
export const cardLang = (c: StoredCard): string => c.edit?.lang ?? c.check?.language?.lang ?? 'en';

/** The user's finish when the chosen print exists in it, else the print's default. */
export function cardFinish(c: StoredCard): Finish {
  const p = chosenPrint(c);
  const f = c.edit?.finish;
  return f && finishesOf(p).includes(f) ? f : defaultFinish(p);
}

/** The prints the check decides between: the same name and artwork among the search's top 20 (indices into `more`),
 * the name read on the card when the check read another one. */
export function sameArtPrints(c: StoredCard): number[] {
  if (!c.result.more) return [];
  const { hits, orig } = nameFirst(c.result.more, c.check?.name?.pick);
  return candidates(hits).map((i) => orig[i]);
}

/** A print and face, for comparing picks. */
export const printKey = (p: { scryfallId: string; back?: boolean }) => `${p.scryfallId}${p.back ? '~back' : ''}`;

/**
 * The prints the picker offers for a card:
 * - `sameArt`: the same-artwork prints the check decides between, best first; a group only from two prints up;
 * - `others`: every other print of the chosen print's name, by set name and number, the chosen one first.
 * The chosen print is always in one of them (it was lost when it was the only same-art print in the top 20).
 */
export function pickerPrints(c: StoredCard, prints: readonly PrintInfo[]): { sameArt: CardMatch[]; others: CardMatch[] } {
  const current = chosenPrint(c);
  const hits = c.result.more ?? c.result.candidates;
  const same = sameArtPrints(c).map((i) => hits[i]);
  const sameArt = same.length > 1 ? same : [];
  const seen = new Set(sameArt.map(printKey));
  const name = current?.name ?? c.result.candidates[0]?.name ?? '';
  const cur = current ? printKey(current) : '';
  const others = prints
    .filter((p) => sameName(name, p.name) && !seen.has(printKey(p)))
    .sort((a, b) => Number(printKey(b) === cur) - Number(printKey(a) === cur) || a.setName.localeCompare(b.setName) || a.cn.localeCompare(b.cn, undefined, { numeric: true }))
    .map((p): CardMatch => ({ ...p, score: 0 }));
  return { sameArt, others };
}

const DECIDED: PrintHow[] = ['only print', 'read', 'read + checked', 'checked', 'checked: kept'];

/**
 * The picture check agreeing with the search ("checked: kept") decides the print only with at least this lead: below
 * it the prints' pictures look alike, and the search's pick among same-art prints is little better than a guess
 * (Odric, 2026-11-30: a corner moved a few pixels turned the search's pick to The List's print, the check "agreed" by
 * 0.002, and the card showed as sure). Measured on every labelled photo (302 cards with same-art prints): kept
 * under 0.015, 19 of 27 right; from 0.015 to 0.08, 25 of 25. At 0.02, 33 cards turn orange, 8 of them wrong.
 */
export const KEPT_LEAD = 0.02;

/** The check decided the print (it's shown as sure), else the user should look. */
export function printDecided(d: PrintDecision | undefined): boolean {
  if (!d || !DECIDED.includes(d.how)) return false;
  return d.how !== 'checked: kept' || (d.margin ?? 0) >= KEPT_LEAD;
}

/**
 * How sure the name is (the tuned model's limits, pipeline.ts), its lead taken over the first other name among the
 * index's top 20: a card with many reprints fills the top 5 with its own name, and the lead to the 5th says nothing.
 */
export function nameConfidence(r: MethodResult): Confidence {
  const top = r.candidates[0];
  if (!top || !r.more) return confidence(r);
  const other = r.more.find((h) => h.name !== top.name);
  return confidence({ ...r, margin: other ? top.score - other.score : 1 });
}

/**
 * How sure a card is, for its colour:
 * - 'user': the user corrected it;
 * - 'pending': its check is still to come (`checking`: the scan reads its cards);
 * - 'sure': the name is sure (or its set code and number were read on the card), and its print decided (the only
 *   print with that artwork, read on the card, or the picture check);
 * - 'review': the name needs a look, or the print is unsure (or not checked among several same-art prints);
 * - 'unknown': no good match.
 */
export type CardStatus = 'user' | 'pending' | 'sure' | 'review' | 'unknown';

export function cardStatus(c: StoredCard, opts: { checking?: boolean } = {}): CardStatus {
  if (c.edit?.print || c.edit?.lang || c.edit?.finish) return 'user';
  if (opts.checking && needsCheck(c)) return 'pending';
  // A name read on the card: sure from its set code and number; from the name line alone, to review.
  const read = c.check?.name?.how;
  const name = read ? (read === 'code' ? 'sure' : 'review') : nameConfidence(c.result);
  if (name !== 'sure') return name;
  if (sameArtPrints(c).length < 2) return 'sure';
  return printDecided(c.check?.print) ? 'sure' : 'review';
}

/**
 * When the card's name itself is in doubt (the picture's match isn't sure, and nothing was read to name it): how much
 * ('review': not sure it's this card; 'unknown': probably not), and the other cards it may be, each by its best print
 * among the search's top 20 (at most `max`). Null when the name is sure, read on the card, or the user's.
 */
export function nameDoubt(c: StoredCard, max = 6): { level: 'review' | 'unknown'; others: CardMatch[] } | null {
  if (c.edit?.print || c.check?.name) return null;
  const level = nameConfidence(c.result);
  if (level === 'sure') return null;
  const top = chosenPrint(c);
  const seen = new Set([top?.name]);
  const others: CardMatch[] = [];
  for (const h of c.result.more ?? c.result.candidates) {
    if (others.length >= max) break;
    if (seen.has(h.name)) continue;
    seen.add(h.name);
    others.push(h);
  }
  return { level, others };
}

/** A card in the list: not removed. */
export const listed = (c: StoredCard): boolean => !c.edit?.removed;

/** The session's cards to export: listed, not sent yet, one item each (key photo id:number). */
export function toExportItems(photos: readonly StoredPhoto[]): ExportItem[] {
  const out: ExportItem[] = [];
  for (const p of photos) {
    for (const c of p.cards) {
      if (!listed(c) || c.sentAt) continue;
      const print = chosenPrint(c);
      if (!print) continue;
      out.push({
        key: `${p.id}:${c.n}`,
        // Moxfield's import finds the print by set and number.
        cardId: '',
        scryfallId: print.scryfallId,
        name: print.name,
        set: print.set,
        setName: print.setName,
        cn: print.cn,
        finish: cardFinish(c),
        lang: cardLang(c),
        // The print's own language (the index's prints: English but for the few printed only in another language).
        printLang: print.lang ?? 'en',
        qty: 1,
        note: 'Scanned',
      });
    }
  }
  return out;
}
