/**
 * A deck's boards as Moxfield's bulk edit holds them: one text per board, a line per printing ("2 Sol Ring (C21) 263",
 * " *F*" foil, " *E*" etched, then maybe more of its own, like tags), the format of its import text and of its own
 * export (seen 2026-12-11). An export puts its cards in by adding lines to those texts (or copies to a line already
 * there) and saving every board at once, after checking that the texts show the deck exactly as read.
 */
import type { Finish } from '@/lib/cards/types';
import type { DeckCard } from '@/lib/decks/types';
import type { ExportItem } from '@/lib/export/types';

/**
 * One line of Moxfield's deck import text: "2 Sol Ring (C21) 263", " *F*" foil, " *E*" etched
 * (the layout of its own export with finishes). No language: a deck has no Language field.
 */
export const deckLine = (i: Pick<ExportItem, 'qty' | 'name' | 'set' | 'cn' | 'finish'>) =>
  `${i.qty} ${i.name} (${i.set.toUpperCase()}) ${i.cn}${i.finish === 'foil' ? ' *F*' : i.finish === 'etched' ? ' *E*' : ''}`;
export const deckText = (items: readonly ExportItem[]) => items.map(deckLine).join('\n');

/** One line: its copies, card name, set and number, finish, and what follows (kept as it is). */
export interface DeckTextLine {
  qty: number;
  name: string;
  set: string;
  cn: string;
  finish: Finish;
  rest: string;
}

const LINE = /^(\d+)x? (.+) \(([A-Za-z0-9]+)\) (\S+?)( \*F\*| \*E\*)?(\s.*)?$/;

/** A line of a board's text, or null when it isn't one Tithies can read (the set and number are needed). */
export function parseDeckLine(line: string): DeckTextLine | null {
  const m = LINE.exec(line.trim());
  if (!m) return null;
  return { qty: Number(m[1]), name: m[2], set: m[3].toLowerCase(), cn: m[4], finish: m[5] === ' *F*' ? 'foil' : m[5] === ' *E*' ? 'etched' : 'nonFoil', rest: m[6] ?? '' };
}

const lines = (text: string) => text.split('\n').filter((l) => l.trim() !== '');
const printKey = (board: string, set: string, cn: string, finish: string) => `${board}|${set.toLowerCase()}|${cn}|${finish}`;

/**
 * The texts show exactly these cards (as read just before), board by board: every line read, the same copies of each
 * printing and finish. The boards the texts don't hold (the commanders) aren't compared. A proxy or an altered card
 * isn't shown by a line: a deck with one doesn't match.
 */
export function textMatches(boards: Readonly<Record<string, string>>, cards: readonly DeckCard[]): boolean {
  const want = new Map<string, number>();
  for (const c of cards) {
    if (!(c.board in boards)) continue;
    if (c.isProxy || c.isAlter) return false;
    const k = printKey(c.board, c.card.set, c.card.cn, c.finish);
    want.set(k, (want.get(k) ?? 0) + c.qty);
  }
  const got = new Map<string, number>();
  for (const [board, text] of Object.entries(boards)) {
    for (const l of lines(text)) {
      const p = parseDeckLine(l);
      if (!p) return false;
      const k = printKey(board, p.set, p.cn, p.finish);
      got.set(k, (got.get(k) ?? 0) + p.qty);
    }
  }
  return want.size === got.size && [...want].every(([k, n]) => got.get(k) === n);
}

/**
 * The texts with these items added, each in its board (ExportItem.board; the mainboard when unset): to the copies of a
 * line of the same printing and finish when there's one, else as a new line. Every board read stays, the others as
 * they were (line by line).
 */
export function textWith(boards: Readonly<Record<string, string>>, items: readonly ExportItem[]): Record<string, string> {
  const out: Record<string, string[]> = Object.fromEntries(Object.entries(boards).map(([b, t]) => [b, lines(t)]));
  for (const i of items) {
    const board = i.board || 'mainboard';
    const list = (out[board] ??= []);
    const at = list.findIndex((l) => {
      const p = parseDeckLine(l);
      return !!p && p.set === i.set.toLowerCase() && p.cn === i.cn && p.finish === i.finish;
    });
    if (at >= 0) {
      const p = parseDeckLine(list[at])!;
      list[at] = list[at].trim().replace(/^\d+/, String(p.qty + i.qty));
    } else list.push(deckLine(i));
  }
  return Object.fromEntries(Object.entries(out).map(([b, ls]) => [b, ls.join('\n')]));
}
