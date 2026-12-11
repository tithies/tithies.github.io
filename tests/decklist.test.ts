import { decklist, formatOf, shownFormat } from '@/lib/export/decklist';
import type { ExportItem } from '@/lib/export/types';
import { draftTarget, newDraft } from '@/lib/export/ui/targets';
import { moxfieldExporter } from '@/lib/sites/moxfield/export';

const item = (name: string, set: string, cn: string, qty: number, board?: string, finish: ExportItem['finish'] = 'nonFoil', more: Partial<ExportItem> = {}): ExportItem => ({
  key: `${set}|${cn}|${finish}`,
  cardId: '',
  scryfallId: '',
  name,
  set,
  setName: '',
  cn,
  finish,
  qty,
  ...(board ? { board } : {}),
  ...more,
});

// A deck like TESTING bulk 4 (2026-12-11): a commander, a mainboard, a sideboard, a maybeboard.
const DECK = [
  item('Ajani Fells the Godsire', 'mh3', '19', 1, 'commanders'),
  item('Sol Ring', 'cmm', '410', 1),
  item('Arcane Signet', 'eld', '331', 1),
  item('Air Response Unit', 'dft', '292', 1, 'sideboard', 'foil'),
  item('Plains', 'vow', '269', 1, 'maybeboard'),
  item('Plains', 'woe', '262', 2, 'maybeboard'),
];

describe('decklists as text', () => {
  it("writes Moxfield's own layouts", () => {
    // Copy for Moxfield: the commander with the mainboard, then SIDEBOARD:; no maybeboard.
    const mox = decklist(DECK, { lines: 'finish', sections: 'moxfield' });
    expect(mox.text).toBe('1 Ajani Fells the Godsire (MH3) 19\n1 Arcane Signet (ELD) 331\n1 Sol Ring (CMM) 410\n\nSIDEBOARD:\n1 Air Response Unit (DFT) 292 *F*');
    expect(mox.left).toEqual([{ board: 'maybeboard', copies: 3 }]);
    // Copy for MTGO and Copy Plain Text: names, SIDEBOARD:, then the commander after a blank line.
    expect(decklist(DECK, { lines: 'name', sections: 'mtgo' }).text).toBe('1 Arcane Signet\n1 Sol Ring\n\nSIDEBOARD:\n1 Air Response Unit\n\n1 Ajani Fells the Godsire');
    // Copy for Arena: About and Name when named, then Commander, Deck, Sideboard.
    expect(decklist(DECK, { lines: 'name', sections: 'arena', name: 'Ajani' }).text).toBe(
      'About\nName Ajani\n\nCommander\n1 Ajani Fells the Godsire\n\nDeck\n1 Arcane Signet\n1 Sol Ring\n\nSideboard\n1 Air Response Unit',
    );
    // With prints, as the user's example.
    expect(decklist(DECK.slice(0, 4), { lines: 'finish', sections: 'arena' }).text).toBe('Commander\n1 Ajani Fells the Godsire (MH3) 19\n\nDeck\n1 Arcane Signet (ELD) 331\n1 Sol Ring (CMM) 410\n\nSideboard\n1 Air Response Unit (DFT) 292 *F*');
  });

  it("writes the headings Moxfield's import knows, and one list of every card", () => {
    expect(decklist(DECK.slice(0, 4), { lines: 'finish', sections: 'headings' }).text).toBe(
      'Commander:\n1 Ajani Fells the Godsire (MH3) 19\n\nDeck\n1 Arcane Signet (ELD) 331\n1 Sol Ring (CMM) 410\n\nSIDEBOARD:\n1 Air Response Unit (DFT) 292 *F*',
    );
    // One list: every board, names merged (the two Plains prints are 3 Plains).
    const list = decklist(DECK, { lines: 'name', sections: 'none' });
    expect(list.text).toBe('1 Air Response Unit\n1 Ajani Fells the Godsire\n1 Arcane Signet\n3 Plains\n1 Sol Ring');
    expect(list.left).toEqual([]);
    // With prints, the two Plains stay apart.
    expect(decklist(DECK.slice(4), { lines: 'print', sections: 'none' }).text).toBe('1 Plains (VOW) 269\n2 Plains (WOE) 262');
    expect(formatOf({ lines: 'name', sections: 'arena' })).toBe('arena');
    expect(formatOf({ lines: 'print', sections: 'mtgo' })).toBeNull();
    // MTGO and Plain text write the same: the one picked stays shown, until its options change.
    expect(shownFormat('plain', { lines: 'name', sections: 'mtgo' })).toBe('plain');
    expect(shownFormat('mtgo', { lines: 'name', sections: 'mtgo' })).toBe('mtgo');
    expect(shownFormat('plain', { lines: 'name', sections: 'arena' })).toBe('arena');
    expect(shownFormat(null, { lines: 'print', sections: 'none' })).toBeNull();
  });
});

describe('the CSV file and the binder target', () => {
  it("writes Moxfield's collection CSV: its import's rows, the Language column set", () => {
    const csv = moxfieldExporter.csvFile!([item('Sol Ring', 'cmm', '410', 2, undefined, 'foil'), item('Opt', 'iko', '2', 1, undefined, 'nonFoil', { lang: 'fr', printLang: 'fr' })]);
    const [header, ...rows] = csv.trim().split('\n');
    expect(header).toMatch(/^"Count","Tradelist Count","Name","Edition"/);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatch(/^"2","2","Sol Ring","cmm".*"foil"/);
    expect(rows[1]).toMatch(/"French"/);
  });

  it('a binder target: new or existing, in one kind', () => {
    const d = newDraft(1, 'moxfield:1' as never, [], '2026-12-11');
    expect(d.kind).toBe('binder');
    expect(draftTarget(d)).toMatchObject({ kind: 'newBinder', name: 'Tithies export 2026-12-11' });
    expect(draftTarget({ ...d, newBinder: false, binderId: 'b1' })).toMatchObject({ kind: 'binder', binderId: 'b1', mode: 'add' });
    // A file is made in the dialog: no target on the site.
    expect(draftTarget({ ...d, kind: 'csv' })).toBeNull();
    expect(draftTarget({ ...d, kind: 'text' })).toBeNull();
  });
});
