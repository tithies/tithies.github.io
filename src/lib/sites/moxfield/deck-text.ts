/**
 * Moxfield's deck import text: a line per print ("2 Sol Ring (C21) 263", " *F*" foil, " *E*" etched), the layout of
 * its own export, each board under its heading. Tried on TESTING decks (2026-12-11): "Commander:", "Deck" (Arena's)
 * and "SIDEBOARD:" (its own export's) put the cards in their boards, every printing and finish apart; "Mainboard:" and
 * every maybeboard heading tried ("Maybeboard:", "MAYBEBOARD:", "Considering:", "Considering", "Maybeboard",
 * "Maybe:") are read as card names ("Could not find card"), their cards landing in the board before.
 */
import type { ExportItem } from '@/lib/export/types';

/**
 * One line of Moxfield's deck import text: "2 Sol Ring (C21) 263", " *F*" foil, " *E*" etched
 * (the layout of its own export with finishes). No language: a deck has no Language field.
 */
export const deckLine = (i: Pick<ExportItem, 'qty' | 'name' | 'set' | 'cn' | 'finish'>) =>
  `${i.qty} ${i.name} (${i.set.toUpperCase()}) ${i.cn}${i.finish === 'foil' ? ' *F*' : i.finish === 'etched' ? ' *E*' : ''}`;
export const deckText = (items: readonly ExportItem[]) => items.map(deckLine).join('\n');

/** Each board's heading in the import text, in a deck's order: the boards it reaches (no maybeboard). */
export const DECK_SECTIONS: readonly (readonly [board: string, heading: string])[] = [
  ['commanders', 'Commander:'],
  ['mainboard', 'Deck'],
  ['sideboard', 'SIDEBOARD:'],
];

/**
 * The import text of these items, each in its board (ExportItem.board; the mainboard when unset): the lines alone when
 * they all go in the mainboard (as before), else each board's lines under its heading, a blank line between boards.
 */
export function deckBoardsText(items: readonly ExportItem[]): string {
  const boardOf = (i: ExportItem) => i.board || 'mainboard';
  if (items.every((i) => boardOf(i) === 'mainboard')) return deckText(items);
  return DECK_SECTIONS.flatMap(([board, heading]) => {
    const on = items.filter((i) => boardOf(i) === board);
    return on.length ? [`${heading}\n${deckText(on)}`] : [];
  }).join('\n\n');
}

/** A new deck's text boards for its bulk edit, every line fresh: each board's items (the commanders aren't a text board). */
export function deckFillBoards(items: readonly ExportItem[]): Record<string, string> {
  const by = new Map<string, ExportItem[]>();
  for (const i of items) by.set(i.board || 'mainboard', [...(by.get(i.board || 'mainboard') ?? []), i]);
  return Object.fromEntries([...by].map(([b, list]) => [b, deckText(list)]));
}
