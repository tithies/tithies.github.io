import type { CardMatch, MethodResult } from '@/features/scanner/pipeline';
import type { StoredCard } from '@/features/scanner/scan-session';
import { nameDoubt } from '@/features/scanner/scan-export';
import { nameDoubtDetail, printHow, setsApart, statusWhy } from '@/features/scanner/ui/card-words';

const quad = [
  { x: 0, y: 0 },
  { x: 63, y: 0 },
  { x: 63, y: 88 },
  { x: 0, y: 88 },
] as StoredCard['quad'];

type Row = Partial<CardMatch & { art: number; finishes: number; marks: number }>;
const hit = (name: string, set: string, cn: string, setName: string, score: number, more: Row = {}): CardMatch =>
  ({ scryfallId: `${set}-${cn}`, name, set, setName, cn, lang: 'en', score, art: 1, finishes: 3, marks: 32, ...more }) as CardMatch;
const result = (hits: CardMatch[]): MethodResult => ({ candidates: hits.slice(0, 5), more: hits, margin: 0.26, turned: false });
type Print = NonNullable<NonNullable<StoredCard['check']>['print']>;
const card = (hits: CardMatch[], print: Print, heightPx = 900): StoredCard => ({ n: 1, quad, heightPx, source: 'model', result: result(hits), check: { print, ms: 1, times: {} } });

const LTR = 'The Lord of the Rings: Tales of Middle-earth';

describe('what a scanned card says about its print', () => {
  it('names the other print and the reason when a small card’s number was read (the user’s Plains, 2026-12-03)', () => {
    // LTR #714 is #273's surge foil: same art, foil only, a foil treatment.
    const hits = [hit('Plains', 'ltr', '714', LTR, 0.84, { finishes: 2, marks: 160 }), hit('Plains', 'ltr', '273', LTR, 0.82)];
    // The user's was 354 px, trusted since the bar moved to 350 px (2026-12-10): 340 px here.
    const c = card(hits, { pick: 1, how: 'read', read: { numbers: ['1', '273'], text: 'BASIC LAND - PLAINS 1 0273' } }, 340);
    const how = printHow(c, 'off');
    expect(how.text).toBe('Small in the photo: check the number');
    expect(how.color).toBe('orange');
    expect(how.detail).toContain('Its bottom line reads 273, so it’s taken for LTR #273 (The Lord of the Rings: Tales of Middle-earth).');
    expect(how.detail).toContain('LTR #714 (special foil) has the same art.');
    expect(statusWhy(c, 'review')).toBe('To review: its print isn’t sure (the card is small in the photo, so its number may be misread)');
    // Its marks left only the pick, but the reading they followed is in doubt: every print with the art is named
    // (Herald's Horn, same photo: 361 px, trusted since 2026-12-10; 340 px here). A print of the same set shows without
    // its set's name again.
    const horn = [hit('Herald’s Horn', '40k', '241', 'Warhammer 40,000 Commander', 0.8), hit('Herald’s Horn', '40k', '241★', 'Warhammer 40,000 Commander', 0.79, { finishes: 2 })];
    const h = printHow(card(horn, { pick: 0, how: 'read + marked', kept: [0], marks: ['• read'], read: { numbers: ['241'], text: '241 40K EN' } }, 340), 'off');
    expect(h.detail).toContain('40K #241★ (foil only) has the same art.');
    const showdown = [hit('Final Showdown', 'otj', '11', 'Outlaws of Thunder Junction', 0.8), hit('Final Showdown', 'otj', '312', 'Outlaws of Thunder Junction', 0.79)];
    const f = printHow(card(showdown, { pick: 0, how: 'checked: kept', margin: 0.02, kept: [0, 1], marks: ['no date'], read: { numbers: [], text: '' } }), 'off');
    expect(f.detail).toContain('But OTJ #312 has the same art and looks almost the same. On the card: no date stamp. Check the number at the bottom left.');
  });

  it('says the bottom line couldn’t be read, and names the look-alike print, not the flavour text read (Eternal Taskmaster)', () => {
    const hits = [hit('Eternal Taskmaster', 'jmp', '228', 'Jumpstart', 0.883, { finishes: 1 }), hit('Eternal Taskmaster', 'war', '90', 'War of the Spark', 0.875)];
    const c = card(hits, { pick: 0, how: 'unsure', margin: 0.015, kept: [0, 1], marks: [], read: { numbers: [], text: 'JACE BELEREN' } }, 607);
    const how = printHow(c, 'off');
    expect(how.text).toBe('Bottom line unreadable: check the print');
    expect(how.detail).toBe(
      'Its bottom line couldn’t be read (blurred, in shadow, covered or too small), so it was matched by its picture: it looks most like JMP #228 (Jumpstart). But WAR #90 (War of the Spark) has the same art and looks almost the same. Check the set symbol (right of the type line) and the set code at the bottom left. If it’s right, pick it to confirm it: the card then turns blue.',
    );
    expect(how.detail).not.toContain('JACE');
    expect(statusWhy(c, 'review')).toBe('To review: its print isn’t sure (its bottom line couldn’t be read, and its prints look alike)');
  });

  it('asks for The List’s icon, a stamp or the foil, by what the twin left shows', () => {
    const list = [hit('Grenzo', 'jmp', '7', 'Jumpstart', 0.86), hit('Grenzo', 'plst', 'JMP-7', 'The List', 0.85, { marks: 36 })];
    const read = { numbers: ['7'], text: '007 R JMP EN' };
    const l = printHow(card(list, { pick: 0, how: 'read + checked', margin: 0.6, kept: [0, 1], read }), 'off');
    expect(l.text).toBe('The List version? Check its icon');
    expect(l.detail).toContain('PLST #JMP-7 (The List) shows the same bottom line and art.');
    expect(l.detail).toContain('Check The List’s icon at the bottom left.');
    const promo = [hit('Grenzo', 'dsk', '32', 'Duskmourn', 0.86), hit('Grenzo', 'pdsk', '32p', 'Duskmourn Promos', 0.85, { marks: 33 })];
    const p = printHow(card(promo, { pick: 0, how: 'read + checked', margin: 0.6, kept: [0, 1], read: { numbers: ['32'], text: '0032 DSK EN' } }), 'off');
    expect(p.text).toBe('Promo version? Check for a stamp');
    expect(p.detail).toContain('PDSK #32p (promo stamp)');
    expect(p.detail).toContain('Check any stamp in the art.');
    // Ranger Class's in-store promo: a mark the scanner doesn't know, and a foil treatment.
    const ranger = [hit('Ranger Class', 'afr', '202', 'Adventures in the Forgotten Realms', 0.86), hit('Ranger Class', 'pafr', '202a', 'Adventures in the Forgotten Realms Promos', 0.84, { marks: 176 })];
    const r = printHow(card(ranger, { pick: 0, how: 'checked: kept', margin: 0.044, kept: [0, 1], marks: ['no stamp', 'no date'], read: { numbers: ['202'], text: '202/281 R AFR EN' } }), 'off');
    expect(r.text).toBe('Special foil? Check the foil');
    expect(r.detail).toContain('The scanner can’t tell a special foil (surge, halo…) from a plain one.');
  });

  it('says when the number read fits none of the prints found, and how to find it (Path of Ancestry)', () => {
    const name = 'Path of Ancestry';
    const hits = [hit(name, 'clb', '907', 'Commander Legends: Battle for Baldur’s Gate', 0.8, { finishes: 1 }), hit(name, 'plst', 'C17-56', 'The List', 0.79, { finishes: 1, marks: 36 }), hit(name, 'c17', '56', 'Commander 2017', 0.78, { finishes: 1 }), hit(name, 'mic', '178', 'Midnight Hunt Commander', 0.77, { finishes: 1 }), hit(name, 'scd', '312', 'Starter Commander Decks', 0.76, { finishes: 1 })];
    // Its picture lead was 0.33 (2026-12-03), sure from the 0.30 bar of 2026-12-10 (the card is read right now): 0.25 here.
    const how = printHow(card(hits, { pick: 3, how: 'checked', margin: 0.25, kept: [0, 1, 2, 3, 4], marks: [], read: { numbers: ['423'], text: '423 C CMM EN' } }), 'off');
    expect(how.text).toBe('Bottom line unclear: check the print');
    expect(how.detail).toContain('Its bottom line wasn’t read clearly (“423” fits none of the prints found with this art)');
    expect(how.detail).toContain('CLB #907 (Commander Legends: Battle for Baldur’s Gate), PLST #C17-56 (The List), C17 #56 (Commander 2017) and 1 more have the same art.');
    // Both the set and The List's icon to check: one phrase, no doubled "and".
    expect(how.detail).toContain('Check the set symbol (right of the type line), and the set code and The List’s icon at the bottom left.');
    expect(how.detail).toContain('type its name and number in the picker’s search');
  });

  it('says what the bottom line showed of a sure print, not the raw text read', () => {
    // Taster of Wares, read with the end of its rules text and the artist's name (the user's photo, 2026-12-03).
    const hits = [hit('Taster of Wares', 'ecl', '121', 'Lorwyn Eclipsed', 0.8), hit('Taster of Wares', 'pecl', '121p', 'Lorwyn Eclipsed Promos', 0.79, { marks: 33 })];
    const c = card(hits, { pick: 0, how: 'read + marked', kept: [0], marks: ['no stamp'], read: { numbers: ['121'], text: 'NT TO CAST THAT SPELL. R 0121 ECL · EN EDGAR SÁNCHEZ HIDALGO' } });
    expect(printHow(c, 'off')).toEqual({ text: 'Read on the card, with its marks', detail: 'Read on its bottom line: ECL #121. On the card: no promo stamp.' });
    // Its set code misread ("M2I"): the number alone.
    const m21 = [hit('Eliminate', 'm21', '97', 'Core Set 2021', 0.8), hit('Eliminate', 'mid', '97', 'Innistrad: Midnight Hunt', 0.79, { art: 1 })];
    expect(printHow(card(m21, { pick: 0, how: 'read', read: { numbers: ['97'], text: '097/274 U M2I EN CHAIS COLD' } }), 'off').detail).toBe('Read on its bottom line: #97.');
  });

  it('tells what sets a print apart from the one taken', () => {
    const pick = hit('X', 'mh3', '194', 'Modern Horizons 3', 0);
    expect(setsApart(hit('X', 'pmh3', '194s', 'MH3 Promos', 0, { marks: 34 }), pick).words).toBe('date stamp');
    expect(setsApart(hit('X', 'mh3', '492', 'Modern Horizons 3', 0, { finishes: 4 }), pick).words).toBe('etched only');
    expect(setsApart(hit('X', 'avr', '228', 'Avacyn Restored', 0, { marks: 0 }), hit('X', 'plst', 'AVR-228', 'The List', 0, { marks: 4 })).look).toEqual(['list']);
  });

  it('points to the picker for another card, whatever its button says', () => {
    const hits = [hit('Grenzo', 'jmp', '7', 'Jumpstart', 0.5), hit('Other', 'm21', '1', 'Core Set 2021', 0.48, { art: 2 })];
    const c: StoredCard = { ...card(hits, { pick: 0, how: 'only print' }), result: { ...result(hits), margin: 0.02 } };
    const doubt = nameDoubt(c)!;
    expect(nameDoubtDetail('Grenzo', doubt)).toMatch(/pick it: the picker shows these too\.$|type its name in the picker’s search\.$/);
  });
});
