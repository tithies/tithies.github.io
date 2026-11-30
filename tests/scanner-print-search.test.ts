import { findPrints, printSearch, searchWords } from '@/features/scanner/print-search';
import type { PrintInfo } from '@/features/scanner/reference';

const print = (name: string, set: string, setName: string, cn: string, more: Partial<PrintInfo> = {}): PrintInfo => ({ scryfallId: `${set}-${cn}`, name, set, setName, cn, lang: 'en', ...more });

// In the pickers' order: by name, then set, then number.
const prints = [
  print('Dryad of the Forest', 'm19', 'Core Set 2019', '170'),
  print('Forest', 'mkm', 'Murders at Karlov Manor', '276'),
  print('Forest Bear', 'por', 'Portal', '164'),
  print("Nature's Lore", 'fic', 'Final Fantasy Commander', '311'),
  print('Sol Ring', 'c21', 'Commander 2021', '263'),
  print('Sol Ring', 'mkc', 'Murders at Karlov Manor Commander', '250'),
  print('Sol Ring', 'plst', 'The List', 'CMM-410'),
  print('Söl Rïng Spirit', 'jpn', 'Test', '1', { lang: 'ja', back: true }),
];
const find = (q: string, limit = 40) => findPrints(prints, printSearch, q, limit).map((p) => `${p.name} ${p.set} ${p.cn}`);

describe('print search', () => {
  it('folds case, accents and apostrophes, and splits on other punctuation', () => {
    expect(searchWords("Nature's Lore · FIC #311")).toEqual(['natures', 'lore', 'fic', '311']);
    expect(searchWords('CMM-410')).toEqual(['cmm', '410']);
    expect(searchWords('Söl')).toEqual(['sol']);
  });

  it('finds a print by words of its name, set code, set name or number, in any order', () => {
    expect(find('sol ring mkc')).toEqual(['Sol Ring mkc 250']);
    expect(find('mkc sol')).toEqual(['Sol Ring mkc 250']);
    expect(find('sol ring karlov')).toEqual(['Sol Ring mkc 250']);
    expect(find('SOL RING · MKC #250')).toEqual(['Sol Ring mkc 250']);
    expect(find('natures lore 311')).toEqual(["Nature's Lore fic 311"]);
    expect(find('sol ring cmm')).toEqual(['Sol Ring plst CMM-410']);
    // Each word starts a word of the print: "ring" doesn't find "Bringer", "ore" isn't a word of "Lore".
    expect(find('ring')).toEqual(['Sol Ring c21 263', 'Sol Ring mkc 250', 'Sol Ring plst CMM-410', 'Söl Rïng Spirit jpn 1']);
    expect(find('ore')).toEqual([]);
    // The language and the back face can be searched too.
    expect(find('sol ja back')).toEqual(['Söl Rïng Spirit jpn 1']);
  });

  it('puts names starting with the first word first, then shorter names; the first ones when nothing is typed', () => {
    expect(find('forest')).toEqual(['Forest mkm 276', 'Forest Bear por 164', 'Dryad of the Forest m19 170']);
    expect(find('sol', 2)).toEqual(['Sol Ring c21 263', 'Sol Ring mkc 250']);
    expect(find('  ', 2)).toEqual(['Dryad of the Forest m19 170', 'Forest mkm 276']);
  });
});
