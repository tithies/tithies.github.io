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
import { candidates, finishOf, MARK, printed, shows, type FinishHow, type PrintDecision, type PrintHow } from './print-check';
import type { PrintInfo } from './reference';
import { needsCheck, recheckKey } from './scan-queue';
import type { LangPrint, StoredCard, StoredPhoto } from './scan-session';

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

/** The print in the card's language to look up, when the card's language isn't its print's own (null otherwise). */
export function langPrintWanted(c: StoredCard): Pick<LangPrint, 'set' | 'cn' | 'lang'> | null {
  const p = chosenPrint(c);
  const lang = cardLang(c);
  if (!p || lang === (p.lang ?? 'en')) return null;
  return { set: p.set, cn: p.cn, lang };
}

const sameLangPrint = (a: Pick<LangPrint, 'set' | 'cn' | 'lang'>, b: Pick<LangPrint, 'set' | 'cn' | 'lang'>) => a.set === b.set && a.cn === b.cn && a.lang === b.lang;

/** The card's print in its language as looked up, when it's for the card's print and language now (else undefined: to look up). */
export function langPrintOf(c: StoredCard): LangPrint | undefined {
  const want = langPrintWanted(c);
  return want && c.langPrint && sameLangPrint(want, c.langPrint) ? c.langPrint : undefined;
}

/** The card with its print in its language as found (`found`), when it's still for its print and language. */
export function withLangPrint(c: StoredCard, found: LangPrint): StoredCard {
  const want = langPrintWanted(c);
  return want && sameLangPrint(want, found) ? { ...c, langPrint: found } : c;
}

/** The Scryfall ids of the prints in their cards' language whose Moxfield card is still to find (cards not sent yet; `sent`: those sent too). */
export function moxfieldIdsToFind(photos: readonly StoredPhoto[], opts: { sent?: boolean } = {}): { photoId: string; n: number; scryfallId: string }[] {
  return photos.flatMap((p) =>
    p.cards.flatMap((c) => {
      const lp = langPrintOf(c);
      return (!c.sentAt || opts.sent) && lp?.scryfallId && lp.moxfieldId === undefined ? [{ photoId: p.id, n: c.n, scryfallId: lp.scryfallId }] : [];
    }),
  );
}

/**
 * The print shown for the card: the chosen print, in the card's language when Scryfall has that print in it (its
 * picture, its Scryfall page). The export adds that one too (toExportItems).
 */
export function shownPrint(c: StoredCard): PrintRow | undefined {
  const p = chosenPrint(c);
  const lp = langPrintOf(c);
  return p && lp?.scryfallId ? { ...p, scryfallId: lp.scryfallId, lang: lp.lang } : p;
}

const FROM_MARKS = { nonfoil: 'nonFoil', foil: 'foil', etched: 'etched' } as const satisfies Record<string, Finish>;

/**
 * The finish the card's marks give its chosen print (print-check.ts finishOf: the bottom line's ★ or •, the shooting
 * star), worked out again for whichever print is chosen; null when the check didn't read the marks (an older check,
 * or the marks model failed). finish null: the print shows a foil mark that wasn't read.
 */
export function readFinish(c: StoredCard): { finish: Finish | null; how: FinishHow } | null {
  const marks = c.check?.marks;
  const p = chosenPrint(c);
  if (!c.check?.v || !marks || !p) return null;
  const r = finishOf(p, marks, !!c.check.lineSeen);
  return { finish: r.finish ? FROM_MARKS[r.finish] : null, how: r.how };
}

/** The user's finish when the chosen print exists in it, else the one its marks give, else the print's default. */
export function cardFinish(c: StoredCard): Finish {
  const p = chosenPrint(c);
  const options = finishesOf(p);
  const f = c.edit?.finish;
  if (f && options.includes(f)) return f;
  const read = readFinish(c)?.finish;
  return read && options.includes(read) ? read : defaultFinish(p);
}

/**
 * Why the card's finish needs a look, or null: 'unread', its print is sold in several finishes and shows a foil mark
 * (the ★ line, or the shooting star on its foils) that couldn't be read (the user's choice, 2026-12-01: then the card
 * is to review). Not for a finish the user set, nor a check that didn't read the marks.
 */
export function finishDoubt(c: StoredCard): 'unread' | null {
  if (c.edit?.finish) return null;
  const r = readFinish(c);
  return r && r.finish === null ? 'unread' : null;
}

/** sameArtPrints by search answer, then by the name's pick: a card's status asks for it several times, on every render. */
const sameArt = new WeakMap<MethodResult, Map<number | undefined, readonly number[]>>();
const NONE: readonly number[] = [];

/** The prints the check decides between: the same name and artwork among the search's top 20 (indices into `more`),
 * the name read on the card when the check read another one. Worked out once per search answer and name read: the
 * list is shared, never to be changed. */
export function sameArtPrints(c: StoredCard): readonly number[] {
  const more = c.result.more;
  if (!more) return NONE;
  const pick = c.check?.name?.pick;
  let byPick = sameArt.get(c.result);
  const known = byPick?.get(pick);
  if (known) return known;
  const { hits, orig } = nameFirst(more, pick);
  const out = candidates(hits).map((i) => orig[i]);
  if (!byPick) sameArt.set(c.result, (byPick = new Map()));
  byPick.set(pick, out);
  return out;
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

const DECIDED: PrintHow[] = ['only print', 'read', 'read + checked', 'checked', 'checked: kept', 'marked', 'read + marked', 'marked + checked', 'year', 'read + year'];

/**
 * The picture alone makes a print sure only from a big lead (the user's choice, 2026-11-30): between same-art prints it
 * compares the Scryfall pictures where they differ, and that's mostly the scans themselves (colour, sharpness, the
 * text's exact place), not what tells the prints apart (the set symbol, the collector line, a stamp), unless their
 * frames really differ (The List's reprint of an old card, a borderless print: leads of 0.35 to 0.84, all right).
 * Measured on every labelled photo (302 cards with same-art prints): 233 showed as sure, 15 of them wrong (Suffer the
 * Past taken for C21 from its rules text, Odric for The List's from a hair's lead, promo stamps up to a 0.164 lead,
 * Path of Ancestry at 0.33 with its print not among the candidates); with these rules 129 do, none wrong, and 104 more
 * need a look (89 of them right).
 */
const ALONE: PrintHow[] = ['checked', 'checked: kept'];
/** The picture check's lead from which its choice alone is sure: 0.40 until 2026-12-10, then 0.30 with MIN_READ_PX 350
 * and SEARCH_LEAD 0.10 (the user's go; v5 + marks v3, 356 same-art cards: the biggest wrong lead 0.11; same-art cards
 * sure 141 → 148 and 161 → 164 on the test and train photos, none wrong). The trainer's verify.ALONE_LEAD. */
export const ALONE_LEAD = 0.3;
/** Under this height in the photo (pixels), a number read on the bottom line may be misread (Artisan of Kozilek at 318;
 * 400 until 2026-12-10: no read on a 350–400 px card was wrong). */
export const MIN_READ_PX = 350;

/**
 * Why a print the check decided still needs a look (it isn't shown as sure), or null (the trainer's verify.py
 * print_doubt, measured with it):
 * - 'marks': a mark contradicted every print left (it was ignored);
 * - 'picture': only the picture check chose it (the bottom line wasn't read, or agreed with prints showing other
 *   lines), by less than ALONE_LEAD; or among the prints the marks left, by less than that;
 * - 'twin': the bottom line (or the marks) left several prints and the picture chose, but another one left shows the
 *   same collector line (the promo-stamped print of a set, The List's of the original) and no mark told them apart;
 * - 'promo': the same, but every such twin is a promo whose mark the marks don't know (a store or event stamp, an
 *   embossed one) or a foil treatment (Ranger Class's in-store promo, PAFR #202a, 2026-12-02: shown as "couldn't
 *   be read" before);
 * - 'small': read on the bottom line of a card too small in the photo to trust the reading.
 * The colour is the same for all; the reason is the text shown.
 */
export function printDoubt(c: StoredCard): PrintDoubt | null {
  const d = c.check?.print;
  if (!d || !DECIDED.includes(d.how)) return null;
  if (d.conflict) return 'marks';
  const twins = twinsLeft(c, d);
  const twin = (): PrintDoubt => (twins.every((h) => marksOf(h) & (MARK.other | MARK.treatment)) ? 'promo' : 'twin');
  const looks = searchLead(c) !== null;
  if (ALONE.includes(d.how) && (d.margin ?? 0) < ALONE_LEAD && !(d.how === 'checked: kept' && looks && !twins.length)) return twins.length && lineShown(c, d) ? twin() : 'picture';
  if ((d.how === 'read + checked' || d.how === 'marked + checked') && twins.length) return twin();
  if (d.how === 'marked + checked' && (d.margin ?? 0) < ALONE_LEAD && !looks) return 'picture';
  if ((d.how === 'read' || d.how === 'read + marked' || d.how === 'year' || d.how === 'read + year') && c.heightPx < MIN_READ_PX) return 'small';
  return null;
}

export type PrintDoubt = 'picture' | 'twin' | 'promo' | 'small' | 'marks';

/**
 * The search's own lead (2026-12-04, the user's idea): same-art prints whose frames really differ (CMM's old-frame
 * Forests against Commander's modern ones, DMR's retro Wild Growth against its modern one) score far apart, while
 * same-frame twins score within a few hundredths. From this lead over the closest other print left, on a card of
 * MIN_READ_PX or more, the picture check agreeing, the print is sure: on every labelled photo (223 cards) the search's
 * pick was never wrong there (the biggest wrong lead 0.149 on a 333 px card, then 0.023), and 11 cards orange for the
 * picture alone turn sure. 0.10 from 2026-12-10 (v5 + marks v3: the wrong leads left were 0.001). The trainer's
 * verify.SEARCH_LEAD.
 */
export const SEARCH_LEAD = 0.1;

/** The search's lead of the print the picture check kept over the closest other print left, when it's SEARCH_LEAD or
 * more on a card big enough; else null. */
export function searchLead(c: StoredCard): number | null {
  const d = c.check?.print;
  if (!d || (d.how !== 'checked: kept' && d.how !== 'marked + checked') || c.heightPx < MIN_READ_PX) return null;
  const more = c.result.more ?? c.result.candidates;
  const pool = d.kept ?? sameArtPrints(c);
  const pick = more[d.pick];
  if (!pick || !pool.includes(d.pick)) return null;
  const others = pool.filter((i) => i !== d.pick && more[i]).map((i) => more[i].score);
  if (!others.length) return null;
  const lead = pick.score - Math.max(...others);
  return lead >= SEARCH_LEAD ? lead : null;
}

const marksOf = (h: CardMatch) => (h as CardMatch & { marks?: number }).marks ?? 0;

/** The prints left by the read and the marks (an older check kept none: every same-art print) that show the chosen
 * print's collector line: the bottom line can't tell them from it. */
function twinsLeft(c: StoredCard, d: PrintDecision): CardMatch[] {
  const more = c.result.more ?? c.result.candidates;
  const pick = more[d.pick];
  if (!pick) return [];
  const line = printed(pick).join(' ');
  return (d.kept ?? sameArtPrints(c)).filter((i) => i !== d.pick && more[i] && printed(more[i]).join(' ') === line).map((i) => more[i]);
}

/** The bottom line read shows the chosen print's number and set code. */
function lineShown(c: StoredCard, d: PrintDecision): boolean {
  const pick = (c.result.more ?? c.result.candidates)[d.pick];
  return !!pick && !!d.read?.numbers.length && shows(pick, { numbers: new Set(d.read.numbers), text: d.read.text });
}

/** The prints a card in doubt for a twin ('twin', 'promo') could also be, for its text. */
export const doubtTwins = (c: StoredCard): CardMatch[] => {
  const d = c.check?.print;
  const why = printDoubt(c);
  return d && (why === 'twin' || why === 'promo') ? twinsLeft(c, d) : [];
};

/** The check decided the print, and it can be trusted (it's shown as sure); else the user should look. */
export const printDecided = (c: StoredCard): boolean => !!c.check?.print && DECIDED.includes(c.check.print.how) && !printDoubt(c);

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
 * - 'sure': the name is sure (or its set code and number were read on the card), its print decided (the only
 *   print with that artwork, or read on the card: printDoubt), and its finish (finishDoubt);
 * - 'review': the name needs a look, the print is unsure (or not checked among several same-art prints), or the
 *   finish couldn't be read (which of them: reviewWhy);
 * - 'unknown': no good match.
 */
export type CardStatus = 'user' | 'pending' | 'sure' | 'review' | 'unknown';

/**
 * Each card's status by its options (0 without the check, else 1 + recheckKey()): the page asks for every card's on
 * every render. A stored card never changes in place (a change makes a new object), so its status holds for its key.
 */
const statuses = new WeakMap<StoredCard, Map<number, CardStatus>>();

export function cardStatus(c: StoredCard, opts: { checking?: boolean } = {}): CardStatus {
  const key = opts.checking ? 1 + recheckKey() : 0;
  let byKey = statuses.get(c);
  const known = byKey?.get(key);
  if (known) return known;
  const status = statusOf(c, !!opts.checking);
  if (!byKey) statuses.set(c, (byKey = new Map()));
  byKey.set(key, status);
  return status;
}

function statusOf(c: StoredCard, checking: boolean): CardStatus {
  if (c.edit?.print || c.edit?.lang || c.edit?.finish) return 'user';
  if (checking && needsCheck(c)) return 'pending';
  const name = nameStatus(c);
  if (name !== 'sure') return name;
  if (!printSure(c)) return 'review';
  return finishDoubt(c) ? 'review' : 'sure';
}

/** How sure the card's name is: a name read on the card is sure from its set code and number, to review from the name
 * line alone; else the picture's match. */
function nameStatus(c: StoredCard): Confidence {
  const read = c.check?.name?.how;
  return read ? (read === 'code' ? 'sure' : 'review') : nameConfidence(c.result);
}

/** The print needs no look: the only one with this artwork among the search's top 20, or decided and trusted. */
const printSure = (c: StoredCard): boolean => sameArtPrints(c).length < 2 || printDecided(c);

/**
 * What makes a card to review (orange), so the page shows what to fix: 'name' (it may be another card), 'print', or
 * 'finish' alone (its name and print are sure, its ★ or • couldn't be read: the Finish field is what to set, not the
 * print, as with Gonti, Canny Acquisitor, the only OTC print of its art, 2026-12-03). Null when it isn't to review.
 */
export function reviewWhy(c: StoredCard): 'name' | 'print' | 'finish' | null {
  if (cardStatus(c) !== 'review') return null;
  if (nameStatus(c) !== 'sure') return 'name';
  return printSure(c) ? 'finish' : 'print';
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

/**
 * "That's right": the user says the card is what it's shown as. Its print and finish become theirs (it turns blue,
 * like a card they corrected) without opening the picker. A card with no print to keep stays as it is.
 */
export function confirmPick(c: StoredCard): StoredCard {
  const print = chosenPrint(c);
  return print ? { ...c, edit: { ...c.edit, print, finish: cardFinish(c) } } : c;
}

/** "That's right" is offered on a card to review or not recognized (orange or red) that has a print to keep. */
export const canConfirm = (c: StoredCard, status: CardStatus): boolean => (status === 'review' || status === 'unknown') && !!chosenPrint(c);

/**
 * Which cards an export takes (keys photo id:number): every card not sent yet but those left out (`excluded`), and the
 * cards already sent that are chosen again (`again`: added once more). Kept while the Scanner page is open.
 */
export interface ExportChoice {
  excluded: ReadonlySet<string>;
  again: ReadonlySet<string>;
}

/** Every card not sent yet, none sent. */
export const ALL_NEW: ExportChoice = { excluded: new Set(), again: new Set() };

/** The card is in the export: a card not sent yet unless left out, one sent only when chosen again. */
export const isChosen = (choice: ExportChoice, key: string, sent: boolean): boolean => (sent ? choice.again.has(key) : !choice.excluded.has(key));

/** The choice with these cards taken (`take`) or left out, the others as they were. */
export function choose(choice: ExportChoice, cards: readonly { key: string; sent: boolean }[], take: boolean): ExportChoice {
  const excluded = new Set(choice.excluded);
  const again = new Set(choice.again);
  for (const { key, sent } of cards) {
    if (sent) {
      if (take) again.add(key);
      else again.delete(key);
    } else if (take) excluded.delete(key);
    else excluded.add(key);
  }
  return { excluded, again };
}

/** The session's cards to export, one item each (key photo id:number): those not sent yet, or with `sent` those sent too (added again). */
export function toExportItems(photos: readonly StoredPhoto[], opts: { sent?: boolean } = {}): ExportItem[] {
  const out: ExportItem[] = [];
  for (const p of photos) {
    for (const c of p.cards) {
      if (c.sentAt && !opts.sent) continue;
      const print = chosenPrint(c);
      if (!print) continue;
      // The print in the card's language goes by Moxfield's card for it, added on its own: Moxfield's CSV import would
      // take the English print. Without it (not looked up, or Moxfield has none), the import finds the print by set and
      // number, with its Language field set.
      const lp = langPrintOf(c);
      const inLang = lp?.scryfallId && lp.moxfieldId ? { cardId: lp.moxfieldId, scryfallId: lp.scryfallId, lang: lp.lang } : null;
      out.push({
        key: `${p.id}:${c.n}`,
        cardId: inLang?.cardId ?? '',
        scryfallId: inLang?.scryfallId ?? print.scryfallId,
        name: print.name,
        set: print.set,
        setName: print.setName,
        cn: print.cn,
        finish: cardFinish(c),
        lang: cardLang(c),
        // The print's own language: the one found in the card's language, else the index's (English but for the few
        // printed only in another language).
        printLang: inLang?.lang ?? print.lang ?? 'en',
        qty: 1,
        note: 'Scanned',
      });
    }
  }
  return out;
}
