/**
 * Splitting a deck folder export into decks (pure). Levels split every group of their depth: level
 * 1 every card by set (say), level 2 each set by rarity… Any group can then be split another way, or
 * not at all (fine-tuning). A group that isn't split is one deck, named by a format: "{groups}" (the
 * groups it is in, "Final Fantasy - Rare - Red"), "{code} - {set}"… A level can make each of its
 * groups a folder (named by its own format) holding the decks and folders it is split into; the
 * names inside then start after it ("Final Fantasy/Rare"). Groups by set use the set a set belongs to
 * (FIC and FIN are both "Final Fantasy"); every color identity of two colors or more is "MultiColor".
 */
import { rootSet, type CardFacts, type ScryfallSet } from '@/lib/cards/scryfall';
import type { ExportItem, GroupKey, Grouping, ItemGroup, SplitChoice } from './types';

export const GROUP_KEYS: readonly GroupKey[] = ['set', 'rarity', 'color'];
export const GROUP_KEY_LABELS: Record<GroupKey, string> = { set: 'Set', rarity: 'Rarity', color: 'Color identity' };
const isGroupKey = (v: unknown): v is GroupKey => typeof v === 'string' && (GROUP_KEYS as readonly string[]).includes(v);

/** Most paths in a grouping's fine-tuning (splits, and names). */
export const MAX_GROUPING_PATHS = 5000;
/** Longest deck name format. */
export const MAX_NAME_FORMAT = 200;
/** The groups' names, in the order they are split: "Final Fantasy - Rare - Red". */
export const DEFAULT_NAME_FORMAT = '{groups}';

/** Every card split by set (each set can then be split its own way), decks named after their groups. */
export const DEFAULT_GROUPING: Grouping = { levels: ['set'], folders: [], folderNames: [], splits: {}, name: DEFAULT_NAME_FORMAT, names: {} };

/** What a deck name format can hold, for the form (an identifier a deck has no value for is left out, with its separator). */
export const NAME_IDENTIFIERS: readonly { id: string; label: string; example: string }[] = [
  { id: '{groups}', label: 'Groups', example: 'Final Fantasy - Rare' },
  { id: '{code}', label: 'Set code', example: 'FIN' },
  { id: '{set}', label: 'Set name', example: 'Final Fantasy' },
  { id: '{rarity}', label: 'Rarity', example: 'Rare' },
  { id: '{color}', label: 'Color identity', example: 'Red' },
  { id: '{folder}', label: 'Folder name', example: 'Spare cards' },
];

const RARITY_ORDER = ['common', 'uncommon', 'rare', 'mythic', 'special', 'bonus', 'unknown'];
const RARITY_LABELS: Record<string, string> = {
  common: 'Common',
  uncommon: 'Uncommon',
  rare: 'Rare',
  mythic: 'Mythic',
  special: 'Special',
  bonus: 'Bonus',
  unknown: 'Unknown rarity',
};
/** Color groups: one per color, then multicolor, colorless, unknown. */
const COLOR_ORDER = ['w', 'u', 'b', 'r', 'g', 'm', 'c', 'x'];
const COLOR_LABELS: Record<string, string> = { w: 'White', u: 'Blue', b: 'Black', r: 'Red', g: 'Green', m: 'MultiColor', c: 'Colorless', x: 'Unknown color' };

/** A value in a path: letters and digits only (set codes are). */
const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** The group of `item` for `key`: its value (in paths) and label (in deck names). */
export function groupOf(item: ExportItem, key: GroupKey): { value: string; label: string } {
  const g = item.group;
  if (key === 'set') {
    const value = clean(g?.set ?? item.set) || 'unknown';
    return { value, label: (g?.setName ?? item.setName) || value.toUpperCase() };
  }
  if (key === 'rarity') {
    const r = clean(g?.rarity ?? '');
    const value = RARITY_LABELS[r] ? r : r ? r : 'unknown';
    return { value, label: RARITY_LABELS[value] ?? value.charAt(0).toUpperCase() + value.slice(1) };
  }
  const c = g?.colors;
  const value = c === undefined || c === '?' ? 'x' : c.length === 0 ? 'c' : c.length > 1 ? 'm' : c.toLowerCase();
  return { value, label: COLOR_LABELS[value] ?? 'Unknown color' };
}

const order = (key: GroupKey, a: { value: string; label: string }, b: { value: string; label: string }) => {
  if (key === 'set') return a.label.localeCompare(b.label) || a.value.localeCompare(b.value);
  const list = key === 'rarity' ? RARITY_ORDER : COLOR_ORDER;
  const ia = list.indexOf(a.value);
  const ib = list.indexOf(b.value);
  return (ia < 0 ? list.length : ia) - (ib < 0 ? list.length : ib) || a.value.localeCompare(b.value);
};

/** One group a path goes through: "set:fin" is { key: 'set', value: 'fin', label: 'Final Fantasy' }. */
export interface GroupPart {
  key: GroupKey;
  value: string;
  label: string;
}

/** One group of cards: every card (the root), or the cards of one set, of one rarity in it… */
export interface GroupNode {
  /** '' for the root, then "set:fin", "set:fin/rarity:rare"… */
  path: string;
  /** Its groups from the root down; empty for the root. */
  parts: GroupPart[];
  /** Their labels ("Final Fantasy", "Rare"). */
  labels: string[];
  label: string;
  items: ExportItem[];
  copies: number;
  /** The keys its path splits by (from the root down). */
  used: GroupKey[];
  /** What its level splits it by (null: its level doesn't split it). */
  auto: GroupKey | null;
  /** Its name as a folder, when it is one (its level makes folders, and it is split). */
  folder: string | null;
  /** The folders it is in, inside the export's folder (from the top; not itself). */
  folders: string[];
  /** Its groups since the folder it is in: `parts` from this index ("{groups}" names only those). */
  from: number;
  /** Split another way than its level says (fine-tuning). */
  overridden: boolean;
  /** How it is split (null: it is one deck), and its groups. */
  split: GroupKey | null;
  children: GroupNode[];
}

const copiesOf = (items: readonly ExportItem[]) => items.reduce((s, i) => s + i.qty, 0);

/** The levels as they apply: known keys, each once. */
const cleanLevels = (levels: readonly GroupKey[]) => levels.filter((k, i) => isGroupKey(k) && levels.indexOf(k) === i);

/**
 * What the level of a group whose path splits by `used` splits it by: its own level's key, or (that
 * key used above, by a group split another way) the first level key not used yet. None past the last level.
 */
export function levelSplit(levels: readonly GroupKey[], used: readonly GroupKey[]): GroupKey | null {
  const ls = cleanLevels(levels);
  if (used.length >= ls.length) return null;
  const own = ls[used.length];
  return !used.includes(own) ? own : (ls.find((k) => !used.includes(k)) ?? null);
}

/**
 * Splits the items group by group: by level, or as the group's fine-tuning says (a key is used once
 * per path at most). `folderName`: the export's folder (its last name is "{folder}" at the top).
 */
export function groupTree(items: readonly ExportItem[], grouping: Grouping, folderName = ''): GroupNode {
  const top = lastSegment(folderName);
  // Only a level with a level after it makes folders (the last one's groups are decks).
  const folderDepths = cleanLevels(grouping.levels).length;
  const build = (path: string, parts: GroupPart[], list: ExportItem[], folders: string[], from: number): GroupNode => {
    const used = parts.map((p) => p.key);
    const auto = levelSplit(grouping.levels, used);
    const own = grouping.splits[path];
    const want = own === undefined ? auto : own === 'none' ? null : own;
    const split = want && isGroupKey(want) && !used.includes(want) ? want : null;
    const labels = parts.map((p) => p.label);
    const label = labels[labels.length - 1] ?? 'All cards';
    const folder =
      split && parts.length > 0 && parts.length < folderDepths && grouping.folders[parts.length - 1] === true
        ? folderNameOf(grouping.folderNames[parts.length - 1] ?? '', parts, from, folders[folders.length - 1] ?? top, label, parts[parts.length - 1].value)
        : null;
    const node: GroupNode = {
      path,
      parts,
      labels,
      label,
      items: list,
      copies: copiesOf(list),
      used,
      auto,
      folder,
      folders,
      from,
      overridden: own !== undefined && split !== auto,
      split,
      children: [],
    };
    if (!split) return node;
    const by = new Map<string, { value: string; label: string; items: ExportItem[] }>();
    for (const i of list) {
      const g = groupOf(i, split);
      const b = by.get(g.value);
      if (b) b.items.push(i);
      else by.set(g.value, { ...g, items: [i] });
    }
    const inner = folder ? [...folders, folder] : folders;
    const innerFrom = folder ? parts.length : from;
    node.children = [...by.values()]
      .sort((a, b) => order(split, a, b))
      .map((g) =>
        build(path ? `${path}/${split}:${g.value}` : `${split}:${g.value}`, [...parts, { key: split, value: g.value, label: g.label }], g.items, inner, innerFrom),
      );
    return node;
  };
  return build('', [], [...items], [], 0);
}

/** The groups that aren't split: one deck each. */
export function leaves(node: GroupNode): GroupNode[] {
  return node.split ? node.children.flatMap(leaves) : [node];
}

/** The node at `path`, if the tree has it. */
export function findNode(node: GroupNode, path: string): GroupNode | null {
  if (node.path === path) return node;
  for (const c of node.children) {
    if (path === c.path || path.startsWith(`${c.path}/`)) return findNode(c, path);
  }
  return null;
}

/** The folder's last name ("Collection/Final Fantasy" → "Final Fantasy"). */
export const lastSegment = (path: string) => path.split('/').filter(Boolean).pop()?.trim() || path.trim();

/** The path of the group a group is in ('' for a group of level 1). */
export const parentPath = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');

/** The name format of the decks at `path`: its own, else the nearest group's it is in, else the folder's. */
export function nameFormatAt(grouping: Grouping, path: string): string {
  for (let p = path; p; p = parentPath(p)) {
    const f = grouping.names[p];
    if (typeof f === 'string' && f.trim()) return f;
  }
  return grouping.name.trim() ? grouping.name : DEFAULT_NAME_FORMAT;
}

const TOKEN = /\{(groups|code|set|rarity|color|folder)\}/gi;
const SEPARATORS = '\\s\\-–—|·•,:;/';
const TRAILING_SEPARATORS = new RegExp(`[${SEPARATORS}]*$`);
const END_SEPARATORS = new RegExp(`^[${SEPARATORS}]+|[${SEPARATORS}]+$`, 'g');

/**
 * A deck's (or folder's) name from `format`: "{groups}" is its groups' labels ("Final Fantasy -
 * Rare"; from `opts.from` on: those since the folder it is in), "{code}" its set's code (FIN),
 * "{set}" its set's name, "{rarity}", "{color}" (its color identity), "{folder}" the last name of
 * `folderName` (the folder it is in). An identifier it has no value for (it isn't split by it) is
 * left out, with the separator before it; brackets left empty go too. Nothing left: `opts.fallback`
 * (by default the folder's name).
 */
export function formatDeckName(format: string, parts: readonly GroupPart[], folderName: string, opts: { from?: number; fallback?: string } = {}): string {
  const folder = lastSegment(folderName);
  const part = (k: GroupKey) => parts.find((p) => p.key === k);
  const value = (id: string): string => {
    switch (id.toLowerCase()) {
      case 'groups':
        return parts
          .slice(opts.from ?? 0)
          .map((p) => p.label)
          .join(' - ');
      case 'code':
        return part('set')?.value.toUpperCase() ?? '';
      case 'set':
        return part('set')?.label ?? '';
      case 'rarity':
        return part('rarity')?.label ?? '';
      case 'color':
        return part('color')?.label ?? '';
      case 'folder':
        return folder;
      default:
        return '';
    }
  };
  let out = '';
  /** The text since the last value put in. */
  let pending = '';
  let last = 0;
  for (const m of format.matchAll(TOKEN)) {
    pending += format.slice(last, m.index);
    last = m.index + m[0].length;
    const v = value(m[1]);
    if (v) {
      out += pending + v;
      pending = '';
    } else pending = pending.replace(TRAILING_SEPARATORS, '');
  }
  out += pending + format.slice(last);
  const name = out
    .replace(/\(\s*\)|\[\s*\]/g, '')
    .replace(/\s+/g, ' ')
    .replace(END_SEPARATORS, '');
  return /[\p{L}\p{N}]/u.test(name) ? name : (opts.fallback ?? folder);
}

/**
 * A folder name with only letters, numbers, spaces and hyphens (what Moxfield takes): accents
 * dropped, "&" is "and", apostrophes, dots and commas go, other signs are spaces ("Avatar: The Last
 * Airbender" → "Avatar The Last Airbender", "Warhammer 40,000" → "Warhammer 40000").
 */
export const plainFolderName = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/['’.,!?]/g, '')
    .replace(/\s*[–—]\s*/g, ' - ')
    .replace(/[^A-Za-z0-9 -]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s-]+|[\s-]+$/g, '');

/** A group's folder name: its format, made plain; else its label, else its value (letters and digits). */
function folderNameOf(format: string, parts: readonly GroupPart[], from: number, inFolder: string, label: string, value: string): string {
  const named = formatDeckName(format.trim() ? format : DEFAULT_NAME_FORMAT, parts, inFolder, { from, fallback: label });
  return plainFolderName(named) || plainFolderName(label) || value.toUpperCase();
}

/**
 * A deck's name: its group's name format (see formatDeckName), with "{groups}" from the folder it is
 * in; the name of that folder when nothing is left (the export's folder when nothing is split).
 */
export const deckName = (node: GroupNode, folderName: string, grouping: Grouping) =>
  formatDeckName(nameFormatAt(grouping, node.path), node.parts, node.folders[node.folders.length - 1] ?? folderName, { from: node.from });

/** Where a deck goes: decks of the same name in the same folder (by name, any case) are one deck. */
export const deckSlot = (folders: readonly string[], name: string) => [...folders, name].map((s) => s.trim().toLowerCase()).join('\n');

/** One deck of a folder export: its name, the folders it is in inside the export's folder (from the top), its cards. */
export interface FolderDeck {
  name: string;
  folder: string[];
  items: ExportItem[];
}

/** The decks of a folder export: one per group not split, by folder and name (groups of the same name in the same folder are one deck). */
export function folderDecks(items: readonly ExportItem[], grouping: Grouping, folderName: string): FolderDeck[] {
  const by = new Map<string, FolderDeck>();
  for (const leaf of leaves(groupTree(items, grouping, folderName))) {
    if (!leaf.items.length) continue;
    const name = deckName(leaf, folderName, grouping);
    const slot = deckSlot(leaf.folders, name);
    const d = by.get(slot);
    if (d) d.items.push(...leaf.items);
    else by.set(slot, { name, folder: leaf.folders, items: [...leaf.items] });
  }
  return [...by.values()];
}

/** Only the fine-tuning the tree uses (a choice for a group the cards don't have, or one its level makes anyway, is dropped). */
export function pruneGrouping(items: readonly ExportItem[], grouping: Grouping): Grouping {
  const splits: Record<string, SplitChoice> = {};
  const names: Record<string, string> = {};
  const walk = (n: GroupNode) => {
    if (n.overridden) splits[n.path] = n.split ?? 'none';
    const f = grouping.names[n.path];
    if (n.path && typeof f === 'string' && f.trim()) names[n.path] = f;
    n.children.forEach(walk);
  };
  walk(groupTree(items, grouping));
  const levels = cleanLevels(grouping.levels);
  const folders = levels.slice(0, -1).map((_, i) => grouping.folders[i] === true);
  while (folders.length && !folders[folders.length - 1]) folders.pop();
  // A level's folder names only where it makes folders.
  const folderNames = folders.map((on, i) => (on ? (grouping.folderNames[i] ?? '') : ''));
  while (folderNames.length && !folderNames[folderNames.length - 1].trim()) folderNames.pop();
  return { levels, folders, folderNames, splits, name: grouping.name, names };
}

/** Names the folders of level `index` (0: level 1) by `format` ('': their groups' names). */
export function setFolderNames(grouping: Grouping, index: number, format: string): Grouping {
  const folderNames = Array.from({ length: Math.max(grouping.folderNames.length, index + 1) }, (_, i) => (i === index ? format.slice(0, MAX_NAME_FORMAT) : (grouping.folderNames[i] ?? '')));
  while (folderNames.length && !folderNames[folderNames.length - 1]) folderNames.pop();
  return { ...grouping, folderNames };
}

/** Makes each group of level `index` (0: level 1) a folder, or not. */
export function setFolders(grouping: Grouping, index: number, on: boolean): Grouping {
  const folders = Array.from({ length: Math.max(grouping.folders.length, index + 1) }, (_, i) => (i === index ? on : grouping.folders[i] === true));
  while (folders.length && !folders[folders.length - 1]) folders.pop();
  return { ...grouping, folders };
}

/**
 * Sets what level `index` (0: level 1) splits by; null: that level and those after it don't split.
 * A key a later level has swaps with the one it replaces.
 */
export function setLevel(grouping: Grouping, index: number, key: GroupKey | null): Grouping {
  const levels = cleanLevels(grouping.levels);
  const at = Math.min(Math.max(0, index), levels.length);
  if (!key) return { ...grouping, levels: levels.slice(0, at) };
  const old = levels[at];
  const later = levels.indexOf(key);
  if (later > at) {
    if (old) levels[later] = old;
    else levels.splice(later, 1);
  } else if (later >= 0 && later < at) return grouping;
  levels[at] = key;
  return { ...grouping, levels };
}

/** Splits the group at `path` another way than its level ('auto': as its level says again); the choices below it are kept. */
export function setSplit(grouping: Grouping, path: string, choice: SplitChoice | 'auto'): Grouping {
  const splits = { ...grouping.splits };
  if (choice === 'auto') delete splits[path];
  else splits[path] = choice;
  return { ...grouping, splits };
}

/** Gives the decks of the group at `path` (and of the groups in it) their own name format ('': the format of the group it is in). */
export function setNameAt(grouping: Grouping, path: string, format: string): Grouping {
  const names = { ...grouping.names };
  if (format) names[path] = format.slice(0, MAX_NAME_FORMAT);
  else delete names[path];
  return { ...grouping, names };
}

/** Back to the levels and the folder's name format everywhere. */
export const clearFineTuning = (grouping: Grouping): Grouping => ({ ...grouping, splits: {}, names: {} });

const SEGMENT = /^(set|rarity|color):[a-z0-9]{1,20}$/;

/** The keys a path splits by, if it is a path of at most `max` groups (null when not valid). */
function pathKeys(path: string, max: number): GroupKey[] | null {
  const segments = path ? path.split('/') : [];
  if (segments.length > max || !segments.every((s) => SEGMENT.test(s))) return null;
  const used = segments.map((s) => s.slice(0, s.indexOf(':')) as GroupKey);
  return new Set(used).size === used.length ? used : null;
}

const entriesOf = (raw: unknown): [string, unknown][] | null => (raw && typeof raw === 'object' && !Array.isArray(raw) ? Object.entries(raw) : null);

/** A grouping from an extension page, rebuilt from its checked fields (null when not valid). */
export function cleanGrouping(raw: unknown): Grouping | null {
  const x = raw as Partial<Record<keyof Grouping, unknown>> | null;
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  const { levels } = x;
  if (!Array.isArray(levels) || levels.length > GROUP_KEYS.length || !levels.every(isGroupKey) || new Set(levels).size !== levels.length) return null;
  if (typeof x.name !== 'string' || x.name.length > MAX_NAME_FORMAT) return null;
  const { folders } = x;
  if (!Array.isArray(folders) || folders.length > GROUP_KEYS.length || !folders.every((f) => typeof f === 'boolean')) return null;
  const { folderNames } = x;
  if (!Array.isArray(folderNames) || folderNames.length > GROUP_KEYS.length || !folderNames.every((f) => typeof f === 'string' && f.length <= MAX_NAME_FORMAT)) return null;
  const splitEntries = entriesOf(x.splits);
  const nameEntries = entriesOf(x.names);
  if (!splitEntries || !nameEntries || splitEntries.length > MAX_GROUPING_PATHS || nameEntries.length > MAX_GROUPING_PATHS) return null;
  const splits: Record<string, SplitChoice> = {};
  for (const [path, choice] of splitEntries) {
    // A group of the last level has no key left to split by.
    const used = pathKeys(path, GROUP_KEYS.length - 1);
    if (!used || !(choice === 'none' || (isGroupKey(choice) && !used.includes(choice)))) return null;
    splits[path] = choice;
  }
  const names: Record<string, string> = {};
  for (const [path, format] of nameEntries) {
    if (!path || !pathKeys(path, GROUP_KEYS.length) || typeof format !== 'string' || format.length > MAX_NAME_FORMAT) return null;
    names[path] = format;
  }
  return { levels: [...levels], folders: [...folders], folderNames: [...folderNames], splits, name: x.name, names };
}

const sortedEntries = <T>(r: Record<string, T>) => Object.entries(r).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

/** A grouping's fields in a fixed order (the digest doesn't depend on how it was built). */
export const groupingFields = (g: Grouping) => [g.levels, g.folders, g.folderNames, sortedEntries(g.splits), g.name, sortedEntries(g.names)];

/** Each item's group (set it belongs to, rarity, color identity), from Scryfall's facts; an item Scryfall doesn't know keeps its own set. */
export function withGroups(items: readonly ExportItem[], facts: ReadonlyMap<string, CardFacts>, sets: ReadonlyMap<string, ScryfallSet>): ExportItem[] {
  return items.map((i) => {
    const f = facts.get(i.scryfallId);
    const root = rootSet(sets, f?.set || i.set);
    const group: ItemGroup = {
      set: clean(root?.code ?? (f?.set || i.set)) || 'unknown',
      setName: root?.name ?? i.setName,
      rarity: f ? clean(f.rarity) : '',
      colors: f ? f.colors : '?',
    };
    return { ...i, group };
  });
}

const GROUP_SET = /^[a-z0-9]{1,20}$/;
const GROUP_RARITY = /^[a-z0-9]{0,20}$/;
const GROUP_COLORS = /^([WUBRG]{0,5}|\?)$/;

/** An item's group from an extension page, if it is one. */
export const validGroup = (g: unknown): g is ItemGroup => {
  const x = g as ItemGroup | null;
  return (
    !!x &&
    typeof x === 'object' &&
    typeof x.set === 'string' &&
    GROUP_SET.test(x.set) &&
    typeof x.setName === 'string' &&
    x.setName.length <= 200 &&
    typeof x.rarity === 'string' &&
    GROUP_RARITY.test(x.rarity) &&
    typeof x.colors === 'string' &&
    GROUP_COLORS.test(x.colors)
  );
};
