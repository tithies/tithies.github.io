/**
 * Decklists as text, to copy or download: the layouts of Moxfield's own "Copy for Moxfield", "Copy for Arena", "Copy
 * for MTGO" and "Copy Plain Text" (read from its answers on a TESTING deck, 2026-12-11), the headings its import
 * knows, and one plain list. Each line is a card's copies and name, with its set and number, and its finish.
 */
import { boardOf, MAINBOARD } from './plan';
import type { ExportItem } from './types';

/** What a line says: "1 Sol Ring", "1 Sol Ring (CMM) 410", "1 Sol Ring (CMM) 410 *F*". */
export type LineStyle = 'name' | 'print' | 'finish';

/**
 * How the boards are laid out:
 * - 'moxfield' (Copy for Moxfield): the commanders and the mainboard, then "SIDEBOARD:";
 * - 'mtgo' (Copy for MTGO, Copy Plain Text): the mainboard, "SIDEBOARD:", then the commanders after a blank line;
 * - 'arena' (Copy for Arena): "About" and "Name" (when named), then "Commander", "Deck" and "Sideboard";
 * - 'headings' (Moxfield's import, every board it knows): "Commander:", "Deck", "SIDEBOARD:";
 * - 'none': every card in one list, whatever its board.
 * None of Moxfield's own has the maybeboard: only 'none' does.
 */
export type SectionStyle = 'moxfield' | 'mtgo' | 'arena' | 'headings' | 'none';

export interface DecklistOptions {
  lines: LineStyle;
  sections: SectionStyle;
  /** The deck's name ("Name …" under "About" in Arena's layout). */
  name?: string;
}

/** The formats offered, by name: Moxfield's own exports first. */
export const DECKLIST_FORMATS: { key: string; label: string; options: Omit<DecklistOptions, 'name'> }[] = [
  { key: 'moxfield', label: 'Moxfield (Copy for Moxfield)', options: { lines: 'finish', sections: 'moxfield' } },
  { key: 'arena', label: 'Arena (Copy for Arena)', options: { lines: 'name', sections: 'arena' } },
  { key: 'mtgo', label: 'MTGO (Copy for MTGO)', options: { lines: 'name', sections: 'mtgo' } },
  { key: 'plain', label: 'Plain text (Copy Plain Text)', options: { lines: 'name', sections: 'mtgo' } },
  { key: 'import', label: 'Moxfield import, every board under its heading', options: { lines: 'finish', sections: 'headings' } },
  { key: 'list', label: 'One list', options: { lines: 'name', sections: 'none' } },
];

export const LINE_STYLES: { value: LineStyle; label: string }[] = [
  { value: 'name', label: 'Name only' },
  { value: 'print', label: 'Name, set and number' },
  { value: 'finish', label: 'Name, set, number and finish' },
];

export const SECTION_STYLES: { value: SectionStyle; label: string }[] = [
  { value: 'moxfield', label: 'Moxfield (SIDEBOARD: after the deck)' },
  { value: 'mtgo', label: 'MTGO (SIDEBOARD:, then the commanders)' },
  { value: 'arena', label: 'Arena (Commander, Deck, Sideboard)' },
  { value: 'headings', label: "Moxfield's import headings (Commander:, Deck, SIDEBOARD:)" },
  { value: 'none', label: 'One list (no boards)' },
];

const sameOptions = (a: Omit<DecklistOptions, 'name'>, b: Omit<DecklistOptions, 'name'>) => a.lines === b.lines && a.sections === b.sections;

/** The format whose options these are, if one (the first: MTGO and Plain text write the same, as Moxfield's do). */
export const formatOf = (o: Omit<DecklistOptions, 'name'>) => DECKLIST_FORMATS.find((f) => sameOptions(f.options, o))?.key ?? null;

/** The format to show: the one picked (`picked`) while the options are still its own, else the first that has them. */
export function shownFormat(picked: string | null, o: Omit<DecklistOptions, 'name'>): string | null {
  const f = DECKLIST_FORMATS.find((x) => x.key === picked);
  return f && sameOptions(f.options, o) ? f.key : formatOf(o);
}

/**
 * The boards a decklist's cards can be put in: those Moxfield's own layouts write (none has the maybeboard; "One list"
 * has no boards at all).
 */
export const DECKLIST_BOARDS: readonly string[] = ['commanders', MAINBOARD, 'sideboard'];

/** The boards each layout writes, in its order (the others are left out). */
const WRITTEN: Record<SectionStyle, readonly string[]> = {
  moxfield: ['commanders', MAINBOARD, 'sideboard'],
  mtgo: [MAINBOARD, 'sideboard', 'commanders'],
  arena: ['commanders', MAINBOARD, 'sideboard'],
  headings: ['commanders', MAINBOARD, 'sideboard'],
  none: [],
};

/** Each board's lines: copies merged by what the line says, sorted by name (as Moxfield's own exports are). */
function lines(items: readonly ExportItem[], style: LineStyle): string[] {
  const by = new Map<string, { name: string; qty: number; text: (qty: number) => string }>();
  for (const i of items) {
    const print = `${i.name} (${i.set.toUpperCase()}) ${i.cn}`;
    const mark = i.finish === 'foil' ? ' *F*' : i.finish === 'etched' ? ' *E*' : '';
    const label = style === 'name' ? i.name : style === 'print' ? print : `${print}${mark}`;
    const prev = by.get(label);
    by.set(label, { name: i.name, qty: (prev?.qty ?? 0) + i.qty, text: (qty) => `${qty} ${label}` });
  }
  return [...by.entries()].sort(([a, x], [b, y]) => x.name.localeCompare(y.name) || a.localeCompare(b)).map(([, v]) => v.text(v.qty));
}

export interface Decklist {
  text: string;
  /** Copies left out, by board (a board the layout has no place for). */
  left: { board: string; copies: number }[];
}

/** The decklist of these items, each in its board (ExportItem.board; the mainboard when unset). */
export function decklist(items: readonly ExportItem[], o: DecklistOptions): Decklist {
  const on = (board: string) => items.filter((i) => boardOf(i) === board);
  const written = WRITTEN[o.sections];
  const left = o.sections === 'none' ? [] : [...new Set(items.map(boardOf))].filter((b) => !written.includes(b)).map((board) => ({ board, copies: on(board).reduce((s, i) => s + i.qty, 0) }));
  const block = (board: string) => lines(on(board), o.lines);
  const parts: string[][] = [];
  switch (o.sections) {
    case 'none':
      parts.push(lines(items, o.lines));
      break;
    case 'moxfield':
      parts.push([...block('commanders'), ...block(MAINBOARD)]);
      if (on('sideboard').length) parts.push(['SIDEBOARD:', ...block('sideboard')]);
      break;
    case 'mtgo':
      parts.push(block(MAINBOARD));
      if (on('sideboard').length) parts.push(['SIDEBOARD:', ...block('sideboard')]);
      if (on('commanders').length) parts.push(block('commanders'));
      break;
    case 'arena':
      if (o.name?.trim()) parts.push(['About', `Name ${o.name.trim()}`]);
      if (on('commanders').length) parts.push(['Commander', ...block('commanders')]);
      parts.push(['Deck', ...block(MAINBOARD)]);
      if (on('sideboard').length) parts.push(['Sideboard', ...block('sideboard')]);
      break;
    case 'headings':
      if (on('commanders').length) parts.push(['Commander:', ...block('commanders')]);
      parts.push(['Deck', ...block(MAINBOARD)]);
      if (on('sideboard').length) parts.push(['SIDEBOARD:', ...block('sideboard')]);
      break;
  }
  return { text: parts.filter((p) => p.length).map((p) => p.join('\n')).join('\n\n'), left };
}
