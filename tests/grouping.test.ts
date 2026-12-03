import type { CardFacts, ScryfallSet } from '@/lib/cards/scryfall';
import {
  cleanGrouping,
  clearFineTuning,
  DEFAULT_GROUPING,
  folderDecks,
  formatDeckName,
  groupTree,
  leaves,
  levelSplit,
  nameFormatAt,
  plainFolderName,
  pruneGrouping,
  setFolderNames,
  setFolders,
  setLevel,
  setNameAt,
  setSplit,
  validGroup,
  withGroups,
  type GroupPart,
} from '@/lib/export/grouping';
import { exportFolderKey, parseExportFolderDefaults } from '@/lib/export/folder-defaults';
import type { ExportItem, GroupKey, Grouping } from '@/lib/export/types';

const item = (name: string, set: string, qty: number, group: Partial<NonNullable<ExportItem['group']>> = {}): ExportItem => ({
  key: `${set}|${name}`,
  cardId: `${set}-${name}`,
  scryfallId: '',
  name,
  set,
  setName: set.toUpperCase(),
  cn: '1',
  finish: 'nonFoil',
  qty,
  group: { set: 'fin', setName: 'Final Fantasy', rarity: 'rare', colors: 'R', ...group },
});

const CARDS = [
  item('Cloud', 'fin', 2, { rarity: 'mythic', colors: 'R' }),
  item('Tifa', 'fin', 1, { rarity: 'rare', colors: 'R' }),
  item('Aerith', 'fic', 3, { rarity: 'rare', colors: 'WG' }),
  item('Sol Ring', 'fic', 1, { rarity: 'uncommon', colors: '' }),
  item('Mabel', 'blb', 4, { set: 'blb', setName: 'Bloomburrow', rarity: 'rare', colors: 'W' }),
];

const g = (levels: GroupKey[], splits: Grouping['splits'] = {}, name = '{groups}', names: Grouping['names'] = {}, folders: boolean[] = [], folderNames: string[] = []): Grouping => ({
  levels,
  folders,
  folderNames,
  splits,
  name,
  names,
});
const copies = (items: ExportItem[]) => items.reduce((s, i) => s + i.qty, 0);
const decks = (grouping: Grouping, folder = 'F') => folderDecks(CARDS, grouping, folder).map((d) => [d.name, copies(d.items)]);
/** Each deck as "folder/…/name" (its folders inside the export's folder), with its cards. */
const placed = (grouping: Grouping, folder = 'F') => folderDecks(CARDS, grouping, folder).map((d) => [[...d.folder, d.name].join('/'), copies(d.items)]);
const names = (grouping: Grouping, folder = 'F') => folderDecks(CARDS, grouping, folder).map((d) => d.name);

describe('Deck folder grouping: levels and fine-tuning', () => {
  it('each level splits every group of its depth, and each deck is named after its groups', () => {
    expect(decks(g(['set', 'rarity']))).toEqual([
      ['Bloomburrow - Rare', 4],
      ['Final Fantasy - Uncommon', 1],
      ['Final Fantasy - Rare', 4],
      ['Final Fantasy - Mythic', 2],
    ]);
    expect(names(g(['set', 'rarity', 'color']))).toEqual([
      'Bloomburrow - Rare - White',
      'Final Fantasy - Uncommon - Colorless',
      'Final Fantasy - Rare - Red',
      'Final Fantasy - Rare - MultiColor',
      'Final Fantasy - Mythic - Red',
    ]);
    // Any order of keys works; nothing split is one deck named after the folder.
    expect(names(g(['rarity', 'color']))).toEqual(['Uncommon - Colorless', 'Rare - White', 'Rare - Red', 'Rare - MultiColor', 'Mythic - Red']);
    expect(folderDecks(CARDS, g([]), 'Collection/Spare cards')).toEqual([{ name: 'Spare cards', folder: [], items: CARDS }]);
    expect(folderDecks(CARDS, DEFAULT_GROUPING, 'F').map((d) => d.name)).toEqual(['Bloomburrow', 'Final Fantasy']);
    // Colorless, and a card Scryfall didn't know.
    expect(folderDecks([item('Sol Ring', 'c21', 1, { colors: '' }), item('Odd', 'xyz', 1, { colors: '?', rarity: '' })], g(['color', 'rarity'], { 'color:c': 'none' }), 'F').map((d) => d.name)).toEqual([
      'Colorless',
      'Unknown color - Unknown rarity',
    ]);
  });

  it('a group can be split another way than its level, or not at all; the groups in it follow the next levels', () => {
    // Set; Final Fantasy by rarity (no level 2), its rares by color; Bloomburrow as its level (not split).
    expect(decks(g(['set'], { 'set:fin': 'rarity', 'set:fin/rarity:rare': 'color' }))).toEqual([
      ['Bloomburrow', 4],
      ['Final Fantasy - Uncommon', 1],
      ['Final Fantasy - Rare - Red', 1],
      ['Final Fantasy - Rare - MultiColor', 3],
      ['Final Fantasy - Mythic', 2],
    ]);
    // Levels set → rarity → color: Bloomburrow kept whole; Final Fantasy by color first, so its colors by rarity (the key left).
    const tuned = g(['set', 'rarity', 'color'], { 'set:blb': 'none', 'set:fin': 'color' });
    expect(names(tuned)).toEqual(['Bloomburrow', 'Final Fantasy - Red - Rare', 'Final Fantasy - Red - Mythic', 'Final Fantasy - MultiColor - Rare', 'Final Fantasy - Colorless - Uncommon']);
    const tree = groupTree(CARDS, tuned);
    expect(tree.children.map((c) => [c.path, c.auto, c.split, c.overridden])).toEqual([
      ['set:blb', 'rarity', null, true],
      ['set:fin', 'rarity', 'color', true],
    ]);
    expect(tree.children[1].children[0]).toMatchObject({ path: 'set:fin/color:r', auto: 'rarity', split: 'rarity', overridden: false });
    expect(levelSplit(['set', 'rarity', 'color'], ['color'])).toBe('rarity');
    expect(levelSplit(['set', 'rarity', 'color'], ['color', 'rarity'])).toBe('set');
    expect(levelSplit(['set'], ['set'])).toBeNull();
    // "set" again under "set" is ignored.
    expect(leaves(groupTree(CARDS, g(['set'], { 'set:fin': 'set' }))).map((n) => n.path)).toEqual(['set:blb', 'set:fin']);
  });

  it('levels: a key once; a key of a later level swaps; "don\'t split" ends them', () => {
    const three = g(['set', 'rarity', 'color']);
    expect(setLevel(three, 0, 'rarity').levels).toEqual(['rarity', 'set', 'color']);
    expect(setLevel(three, 1, 'color').levels).toEqual(['set', 'color', 'rarity']);
    expect(setLevel(three, 1, null).levels).toEqual(['set']);
    expect(setLevel(g(['set']), 1, 'color').levels).toEqual(['set', 'color']);
    // A key of an earlier level isn't taken twice.
    expect(setLevel(three, 2, 'set').levels).toEqual(['set', 'rarity', 'color']);
    expect(setLevel(g([]), 0, 'set').levels).toEqual(['set']);
  });

  it('fine-tuning: set, back to the level, kept for the groups the cards have only', () => {
    const base = g(['set', 'rarity', 'color']);
    const t = setNameAt(setSplit(setSplit(base, 'set:fin', 'color'), 'set:blb', 'none'), 'set:blb', 'Mabel');
    expect(t.splits).toEqual({ 'set:fin': 'color', 'set:blb': 'none' });
    expect(setSplit(t, 'set:fin', 'auto').splits).toEqual({ 'set:blb': 'none' });
    expect(setNameAt(t, 'set:blb', '').names).toEqual({});
    expect(clearFineTuning(t)).toEqual(base);
    // Only what the cards have, and what changes something, is kept in a target (Final Fantasy's reds split by rarity anyway).
    expect(pruneGrouping(CARDS, { ...t, splits: { ...t.splits, 'set:zzz': 'color', 'set:fin/color:r': 'rarity' }, names: { ...t.names, 'set:zzz': 'x', 'set:fin': ' ' } })).toEqual(t);
  });
});

describe('Deck folder grouping: folders inside the folder', () => {
  it('a level can make each of its groups a folder; the decks inside are named from the groups after it', () => {
    expect(placed(g(['set', 'rarity'], {}, '{groups}', {}, [true]))).toEqual([
      ['Bloomburrow/Rare', 4],
      ['Final Fantasy/Uncommon', 1],
      ['Final Fantasy/Rare', 4],
      ['Final Fantasy/Mythic', 2],
    ]);
    // Folders of folders; explicit identifiers still name from every group; {folder} is the folder a deck is in.
    expect(placed(g(['set', 'rarity', 'color'], {}, '{groups}', {}, [true, true]))).toContainEqual(['Final Fantasy/Rare/MultiColor', 3]);
    expect(placed(g(['set', 'rarity'], {}, '{code} {rarity}', {}, [true]))).toContainEqual(['Final Fantasy/FIN Rare', 4]);
    expect(placed(g(['set', 'rarity'], {}, '{folder} - {groups}', {}, [true]))).toContainEqual(['Final Fantasy/Final Fantasy - Mythic', 2]);
    // Each level its own folder names.
    expect(placed(g(['set', 'rarity', 'color'], {}, '{groups}', {}, [true, true], ['{code}', 'Box of {rarity}s']))).toEqual([
      ['BLB/Box of Rares/White', 4],
      ['FIN/Box of Uncommons/Colorless', 1],
      ['FIN/Box of Rares/Red', 1],
      ['FIN/Box of Rares/MultiColor', 3],
      ['FIN/Box of Mythics/Red', 2],
    ]);
    // Level 2 only: a folder named after the groups since the folder it is in.
    expect(placed(g(['set', 'rarity', 'color'], {}, '{groups}', {}, [false, true]))).toEqual([
      ['Bloomburrow - Rare/White', 4],
      ['Final Fantasy - Uncommon/Colorless', 1],
      ['Final Fantasy - Rare/Red', 1],
      ['Final Fantasy - Rare/MultiColor', 3],
      ['Final Fantasy - Mythic/Red', 2],
    ]);
  });

  it('a group that isn’t split stays a deck; the last level makes no folders; folders of the same name are one', () => {
    // Bloomburrow kept whole: a deck next to the Final Fantasy folder.
    expect(placed(g(['set', 'rarity'], { 'set:blb': 'none' }, '{groups}', {}, [true]))).toEqual([
      ['Bloomburrow', 4],
      ['Final Fantasy/Uncommon', 1],
      ['Final Fantasy/Rare', 4],
      ['Final Fantasy/Mythic', 2],
    ]);
    expect(placed(g(['set'], { 'set:fin': 'rarity' }, '{groups}', {}, [true]))).toEqual([
      ['Bloomburrow', 4],
      ['Final Fantasy - Uncommon', 1],
      ['Final Fantasy - Rare', 4],
      ['Final Fantasy - Mythic', 2],
    ]);
    expect(placed(g(['set', 'rarity'], {}, '{groups}', {}, [true], ['Box']))).toEqual([
      ['Box/Rare', 8],
      ['Box/Uncommon', 1],
      ['Box/Mythic', 2],
    ]);
    const tree = groupTree(CARDS, g(['set', 'rarity'], {}, '{groups}', {}, [true], ['{code} {set}']), 'Collection/Spares');
    expect(tree.children.map((c) => [c.folder, c.folders])).toEqual([
      ['BLB Bloomburrow', []],
      ['FIN Final Fantasy', []],
    ]);
    expect(tree.children[1].children[0]).toMatchObject({ folder: null, folders: ['FIN Final Fantasy'], from: 1 });
  });

  it('folder names have letters, numbers, spaces and hyphens only', () => {
    expect(plainFolderName('Avatar: The Last Airbender')).toBe('Avatar The Last Airbender');
    expect(plainFolderName("Assassin's Creed")).toBe('Assassins Creed');
    expect(plainFolderName('Warhammer 40,000 Commander')).toBe('Warhammer 40000 Commander');
    expect(plainFolderName('Magic: The Gathering—Conspiracy')).toBe('Magic The Gathering - Conspiracy');
    expect(plainFolderName('Pokémon & Friends / Promos')).toBe('Pokemon and Friends Promos');
    expect(plainFolderName(' -- ')).toBe('');
    const odd = [item('Odd', 'xyz', 1, { set: 'xyz', setName: '???', rarity: 'rare' })];
    expect(folderDecks(odd, g(['set', 'rarity'], {}, '{groups}', {}, [true]), 'F').map((d) => d.folder)).toEqual([['XYZ']]);
  });

  it('folders per level: on and off', () => {
    expect(setFolders(g(['set', 'rarity', 'color']), 1, true).folders).toEqual([false, true]);
    expect(setFolders(setFolders(g(['set', 'rarity', 'color']), 1, true), 1, false).folders).toEqual([]);
    // Kept in a target only for the levels with a level after them.
    expect(pruneGrouping(CARDS, g(['set', 'rarity'], {}, '{groups}', {}, [true, true])).folders).toEqual([true]);
    expect(pruneGrouping(CARDS, g(['set'], {}, '{groups}', {}, [true])).folders).toEqual([]);
    // A level's folder names only where it makes folders.
    expect(pruneGrouping(CARDS, g(['set', 'rarity', 'color'], {}, '{groups}', {}, [false, true], ['{code}', '{rarity}'])).folderNames).toEqual(['', '{rarity}']);
    expect(pruneGrouping(CARDS, g(['set', 'rarity', 'color'], {}, '{groups}', {}, [true], ['{code}', '{rarity}'])).folderNames).toEqual(['{code}']);
    expect(setFolderNames(g(['set', 'rarity']), 1, '{rarity}').folderNames).toEqual(['', '{rarity}']);
    expect(setFolderNames(setFolderNames(g(['set', 'rarity']), 1, '{rarity}'), 1, '').folderNames).toEqual([]);
  });
});

describe('Deck folder grouping: deck names', () => {
  const parts: GroupPart[] = [
    { key: 'set', value: 'fin', label: 'Final Fantasy' },
    { key: 'rarity', value: 'rare', label: 'Rare' },
  ];
  it('fills in the identifiers, and leaves out those the deck has no value for, with their separator', () => {
    expect(formatDeckName('{code} - {set} - {rarity}', parts, 'Spares')).toBe('FIN - Final Fantasy - Rare');
    expect(formatDeckName('{CODE} {Set} [{groups}]', parts, 'Spares')).toBe('FIN Final Fantasy [Final Fantasy - Rare]');
    expect(formatDeckName('{code} - {set} - {color}', parts, 'Spares')).toBe('FIN - Final Fantasy');
    expect(formatDeckName('{color} - {set}', parts, 'Spares')).toBe('Final Fantasy');
    expect(formatDeckName('{set} - {color} | {rarity}', parts, 'Spares')).toBe('Final Fantasy | Rare');
    expect(formatDeckName('{set} ({color})', parts, 'Spares')).toBe('Final Fantasy');
    expect(formatDeckName('Box {color} {set}', parts, 'Spares')).toBe('Box Final Fantasy');
    expect(formatDeckName('{folder}: {set}', parts, 'Collection/Spares')).toBe('Spares: Final Fantasy');
    // Text as typed, unknown braces too; nothing left is the folder's name.
    expect(formatDeckName('My {deck} {rarity}s', parts, 'Spares')).toBe('My {deck} Rares');
    expect(formatDeckName('{color}', parts, 'Collection/Spares')).toBe('Spares');
    expect(formatDeckName('{groups}', [], 'Collection/Spares')).toBe('Spares');
  });

  it('a group’s own format names its decks and those of the groups in it; the same name is one deck', () => {
    const grouping = g(['set', 'rarity'], {}, '{code} {rarity}', { 'set:fin': '{set}: {rarity}', 'set:fin/rarity:mythic': 'Chase cards' });
    expect(nameFormatAt(grouping, 'set:fin/rarity:rare')).toBe('{set}: {rarity}');
    expect(nameFormatAt(grouping, 'set:blb/rarity:rare')).toBe('{code} {rarity}');
    expect(nameFormatAt({ ...grouping, name: ' ' }, 'set:blb')).toBe('{groups}');
    expect(decks(grouping)).toEqual([
      ['BLB Rare', 4],
      ['Final Fantasy: Uncommon', 1],
      ['Final Fantasy: Rare', 4],
      ['Chase cards', 2],
    ]);
    // Merging groups by name: every rare in one deck, whatever its set.
    expect(decks(g(['set', 'rarity'], {}, '{rarity}'))).toEqual([
      ['Rare', 8],
      ['Uncommon', 1],
      ['Mythic', 2],
    ]);
  });
});

describe('Deck folder grouping: Scryfall facts and checks', () => {
  it('merges a set with the sets it holds (FIC → FIN) from Scryfall’s facts', () => {
    const sets = new Map<string, ScryfallSet>([
      ['fin', { code: 'fin', name: 'Final Fantasy' }],
      ['fic', { code: 'fic', name: 'Final Fantasy Commander', parent: 'fin' }],
      ['trk', { code: 'trk', name: 'Star Trek' }],
      ['trc', { code: 'trc', name: 'Star Trek Commander', parent: 'trk' }],
      ['atrc', { code: 'atrc', name: 'Star Trek Commander Art Series', parent: 'trc' }],
    ]);
    const facts = new Map<string, CardFacts>([
      ['11111111-1111-1111-1111-111111111111', { set: 'fic', rarity: 'rare', colors: 'WU' }],
      ['22222222-2222-2222-2222-222222222222', { set: 'atrc', rarity: 'common', colors: '' }],
    ]);
    const raw = (id: string, set: string): ExportItem => ({ ...item('x', set, 1), scryfallId: id, group: undefined });
    const [a, b, c] = withGroups([raw('11111111-1111-1111-1111-111111111111', 'fic'), raw('22222222-2222-2222-2222-222222222222', 'atrc'), raw('', 'plst')], facts, sets);
    expect(a.group).toEqual({ set: 'fin', setName: 'Final Fantasy', rarity: 'rare', colors: 'WU' });
    expect(b.group).toEqual({ set: 'trk', setName: 'Star Trek', rarity: 'common', colors: '' });
    // Unknown to Scryfall: its own set, unknown rarity and color.
    expect(c.group).toEqual({ set: 'plst', setName: 'PLST', rarity: '', colors: '?' });
    expect([a, b, c].every((i) => validGroup(i.group))).toBe(true);
  });

  it('checks a grouping from an extension page', () => {
    const ok = g(['set', 'rarity'], { 'set:fin': 'color', 'set:fin/color:r': 'none' }, '{code} - {rarity}', { 'set:fin/color:r/rarity:rare': 'x' });
    expect(cleanGrouping(ok)).toEqual(ok);
    expect(cleanGrouping(DEFAULT_GROUPING)).toEqual(DEFAULT_GROUPING);
    // From before the levels.
    expect(cleanGrouping({ '': 'set', 'set:fin': 'rarity' })).toBeNull();
    expect(cleanGrouping({})).toBeNull();
    expect(cleanGrouping([])).toBeNull();
    expect(cleanGrouping({ ...ok, levels: ['name'] })).toBeNull();
    expect(cleanGrouping({ ...ok, levels: ['set', 'set'] })).toBeNull();
    expect(cleanGrouping({ ...ok, splits: { 'set:fin': 'set' } })).toBeNull();
    expect(cleanGrouping({ ...ok, splits: { 'set:fin/set:fic': 'rarity' } })).toBeNull();
    expect(cleanGrouping({ ...ok, splits: { 'set:fin/rarity:rare/color:r': 'none' } })).toBeNull();
    expect(cleanGrouping({ ...ok, splits: { 'set:F I N': 'rarity' } })).toBeNull();
    expect(cleanGrouping({ ...ok, name: 'x'.repeat(201) })).toBeNull();
    expect(cleanGrouping({ ...ok, names: { '': 'x' } })).toBeNull();
    expect(cleanGrouping({ ...ok, names: { 'set:fin': 3 } })).toBeNull();
    expect(cleanGrouping({ ...ok, folders: [true, true] })).toEqual({ ...ok, folders: [true, true] });
    expect(cleanGrouping({ ...ok, folders: ['yes'] })).toBeNull();
    expect(cleanGrouping({ ...ok, folderNames: ['{code}', 'x'.repeat(201)] })).toBeNull();
    expect(cleanGrouping({ ...ok, folderNames: '{code}' })).toBeNull();
    // From before the folders.
    const { folders: _, folderNames: __, ...before } = ok;
    expect(cleanGrouping(before)).toBeNull();
    expect(validGroup({ set: 'fin', setName: 'x', rarity: 'rare', colors: 'WX' })).toBe(false);
  });

  it('remembers the levels and the name format per account, each field repaired on its own', () => {
    expect(exportFolderKey('moxfield:1')).toBe('local:exportFolder:moxfield:1');
    const none = { folders: [], folderNames: [] };
    expect(parseExportFolderDefaults(undefined)).toEqual({ levels: ['set'], name: '{groups}', ...none });
    expect(parseExportFolderDefaults({ levels: ['rarity', 'color'], name: '{code}', folders: [true], folderNames: ['{set}'] })).toEqual({ levels: ['rarity', 'color'], name: '{code}', folders: [true], folderNames: ['{set}'] });
    expect(parseExportFolderDefaults({ levels: ['set', 'set'], name: '{code}' })).toEqual({ levels: ['set'], name: '{code}', ...none });
    expect(parseExportFolderDefaults({ levels: ['rarity'], name: 7, folders: 'x' })).toEqual({ levels: ['rarity'], name: '{groups}', ...none });
  });
});
