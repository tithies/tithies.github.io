import type { DeckCard } from '@/lib/decks/types';
import type { ExportItem } from '@/lib/export/types';
import { parseDeckLine, textMatches, textWith } from '@/lib/sites/moxfield/deck-text';

const card = (name: string, set: string, cn: string, qty: number, board = 'mainboard', more: Partial<DeckCard> = {}): DeckCard =>
  ({ board, qty, finish: 'nonFoil', isProxy: false, isAlter: false, card: { name, set, cn } as DeckCard['card'], ...more }) as DeckCard;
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

describe("a deck's boards as Moxfield's bulk edit text", () => {
  it('reads its lines: copies, name, set and number, finish, and what follows', () => {
    expect(parseDeckLine('2 Sol Ring (C21) 263')).toEqual({ qty: 2, name: 'Sol Ring', set: 'c21', cn: '263', finish: 'nonFoil', rest: '' });
    expect(parseDeckLine('1 Air Response Unit (DFT) 292 *F*')).toMatchObject({ finish: 'foil', cn: '292' });
    expect(parseDeckLine('1 Alrund, God of the Cosmos // Hakka, Whispering Raven (KHM) 40 *E* #Card-Draw')).toMatchObject({ name: 'Alrund, God of the Cosmos // Hakka, Whispering Raven', finish: 'etched', rest: ' #Card-Draw' });
    expect(parseDeckLine('1 B.F.M. (Big Furry Monster) (UGL) 28')).toMatchObject({ name: 'B.F.M. (Big Furry Monster)', set: 'ugl', cn: '28' });
    expect(parseDeckLine('1 Plains')).toBeNull();
  });

  it('matches a deck only when it shows exactly its cards, board by board (the commanders apart)', () => {
    const boards = { mainboard: '10 Island (DSK) 279\n2 Opt (XLN) 65', sideboard: '1 Opt (XLN) 65 *F*', maybeboard: '' };
    const deck = [card('Island', 'dsk', '279', 10), card('Opt', 'xln', '65', 2), { ...card('Opt', 'xln', '65', 1, 'sideboard'), finish: 'foil' as const }, card('Atraxa', 'one', '196', 1, 'commanders')];
    expect(textMatches(boards, deck)).toBe(true);
    expect(textMatches(boards, deck.slice(1))).toBe(false);
    expect(textMatches({ ...boards, maybeboard: '1 Plains' }, deck)).toBe(false);
    expect(textMatches(boards, [...deck.slice(0, 3).map((c, i) => (i ? c : { ...c, isProxy: true })), deck[3]])).toBe(false);
  });

  it('adds the cards to the copies of their line, or as new lines, each in its board', () => {
    const boards = { mainboard: '10 Island (DSK) 279 #Lands', sideboard: '', tokens: '' };
    const out = textWith(boards, [item('Island', 'dsk', '279', 2), item('Opt', 'xln', '65', 1, 'sideboard', 'foil'), item('Plains', 'vow', '269', 1, 'maybeboard'), item('Plains', 'woe', '262', 1, 'maybeboard')]);
    expect(out).toEqual({ mainboard: '12 Island (DSK) 279 #Lands', sideboard: '1 Opt (XLN) 65 *F*', tokens: '', maybeboard: '1 Plains (VOW) 269\n1 Plains (WOE) 262' });
  });
});
