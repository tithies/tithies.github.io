import type { ExportItem } from '@/lib/export/types';
import { deckBoardsText, deckFillBoards } from '@/lib/sites/moxfield/deck-text';

const item = (name: string, set: string, cn: string, qty: number, board?: string, finish: ExportItem['finish'] = 'nonFoil'): ExportItem => ({
  key: `${set}|${cn}`,
  cardId: '',
  scryfallId: '',
  name,
  set,
  setName: '',
  cn,
  finish,
  qty,
  ...(board ? { board } : {}),
});

describe("Moxfield's deck import text", () => {
  it('writes the lines alone when every card goes in the mainboard, else each board under its heading', () => {
    expect(deckBoardsText([item('Sol Ring', 'c21', '263', 2), item('Opt', 'xln', '65', 1, 'mainboard', 'foil')])).toBe('2 Sol Ring (C21) 263\n1 Opt (XLN) 65 *F*');
    // The headings Moxfield's import knows (tried on TESTING decks, 2026-12-11), in a deck's order.
    expect(deckBoardsText([item('Opt', 'xln', '65', 1, 'sideboard', 'etched'), item('Sol Ring', 'c21', '263', 1), item('Atraxa', 'one', '196', 1, 'commanders')])).toBe(
      'Commander:\n1 Atraxa (ONE) 196\n\nDeck\n1 Sol Ring (C21) 263\n\nSIDEBOARD:\n1 Opt (XLN) 65 *E*',
    );
  });

  it("gives a new deck's bulk edit each board's lines", () => {
    expect(deckFillBoards([item('Plains', 'vow', '269', 1, 'maybeboard'), item('Sol Ring', 'c21', '263', 1), item('Plains', 'woe', '262', 1, 'maybeboard')])).toEqual({
      maybeboard: '1 Plains (VOW) 269\n1 Plains (WOE) 262',
      mainboard: '1 Sol Ring (C21) 263',
    });
  });
});
