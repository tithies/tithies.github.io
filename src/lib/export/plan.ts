/**
 * What an export will do, computed from a live read of the target account (pure: the dialog's
 * preview and the background job compute the same plan, and compare digests).
 */
import type { AccountKey } from '@/lib/accounts/types';
import { langLabel, langOf } from '@/lib/cards/languages';
import { copyKey } from '@/lib/cards/prints';
import type { CollectionEntry } from '@/lib/cards/types';
import type { DeckCard, DeckFolder, DeckSummary } from '@/lib/decks/types';
import { folderDecks, groupingFields, lastSegment, type FolderDeck } from './grouping';
import {
  isDeckTarget,
  type DeckBoardChoice,
  type DeckContent,
  type DeckPlan,
  type DeckTarget,
  type ExportItem,
  type ExportPlan,
  type ExportTarget,
  type PlanWarning,
  type RemovedEntry,
  type TargetRead,
  type TargetState,
} from './types';

/** Most decks one deck folder export makes or adds to. */
export const MAX_FOLDER_DECKS = 100;
/** The board deck exports write into, unless a card is given another (ExportItem.board). */
export const MAINBOARD = 'mainboard';
/** The board of commanders: only a commander deck has it. */
export const COMMANDERS = 'commanders';
/** The board an item goes in, in a deck. */
export const boardOf = (i: Pick<ExportItem, 'board'>): string => i.board || MAINBOARD;
/** A board as the steps say it: "mainboard", "sideboard", "commanders board", "signature spells board". */
export const boardWord = (board: string): string => {
  const words = board.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return words.endsWith('board') ? words : `${words} board`;
};
/** The boards in a deck's order (the others after, by name). */
const BOARD_ORDER = ['commanders', 'companions', 'signatureSpells', 'mainboard', 'sideboard', 'maybeboard'];
const boardRank = (b: string) => (BOARD_ORDER.includes(b) ? BOARD_ORDER.indexOf(b) : BOARD_ORDER.length);

/** Most rows in one import, and most entries removed in one request (the site's limits, see its exporter). */
export interface PlanLimits {
  importRows: number;
  removeEntries: number;
  pageSize: number;
  /**
   * Items the site's import can't add as they are, added one request each instead (Moxfield: a
   * print in another language than English, whose CSV import would pick the English print).
   */
  oneByOne?: (item: ExportItem) => boolean;
  /**
   * Decks: most cards a deck holds (every board), most copies of a card one add by card id sends,
   * import text lines per request, and the items the import text can't add as they are.
   */
  deck?: {
    maxCards: number;
    maxAddQty: number;
    importLines: number;
    oneByOne: (item: ExportItem) => boolean;
    /**
     * The boards a card can be put in besides the mainboard (the import text fills only the mainboard: a card for
     * another board is added on its own, by its card id, which `hasCardId` says it has). None: the mainboard only.
     */
    boards?: readonly string[];
    hasCardId?: (item: ExportItem) => boolean;
    /**
     * The boards the site's bulk edit holds as text (the mainboard among them): a card for one of them goes in with
     * the deck's other cards, in one change (exporters.ts bulk); the others (the commanders) by card id.
     */
    textBoards?: readonly string[];
    /**
     * A deck board holds one print of each card (Moxfield, unless its user allows several printings), and adding a
     * card by its id where that card already is sets that entry's quantity: no card added on its own may meet another
     * of its name in its board (boardClash).
     */
    onePrintPerBoard?: boolean;
    /** The deck formats that have a Commanders board, and the one a new deck with commanders is made in. */
    commanderFormats?: readonly string[];
    commanderFormat?: string;
    /** Why the site wouldn't take a new folder `name` in `parent` (a full "/"-separated path; null: at the top), or null when it would. */
    newFolder?: (parent: string | null, name: string) => string | null;
    /** Shortest and longest deck name the site takes. */
    nameLength?: { min: number; max: number };
  };
}

export interface PlanContext {
  /** The account the cards come from (its comparison), if any. */
  sourceAccountKey: AccountKey | null;
  /** "alice" */
  targetName: string;
  limits: PlanLimits;
  /** Tithies has a recent snapshot of the target's collection: reading it again is usually one page (its changes). */
  savedCollection?: boolean;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-CA')} ${n === 1 ? one : many}`;

/**
 * What the preview must read: nothing more than the binder list for a new binder, the binder's
 * cards for an existing one, the collection's totals to add to it, the whole of it to replace it.
 */
export function previewRead(target: ExportTarget): TargetRead {
  // Decks: the deck list and folders (its counts are enough to add), plus an existing deck's cards (for its check).
  if (target.kind === 'deck') return { kind: 'decks', publicIds: [target.publicId] };
  if (isDeckTarget(target)) return { kind: 'decks' };
  if (target.kind === 'newBinder') return { kind: 'binders' };
  if (target.kind === 'binder') return { kind: 'binder', binderId: target.binderId };
  return target.mode === 'replace' ? { kind: 'collection' } : { kind: 'totals' };
}

/** What the export reads before changing anything: the preview's read, and the whole collection to add to it (the check compares every print). */
export function beforeRead(target: ExportTarget): TargetRead {
  return target.kind === 'collection' ? { kind: 'collection' } : previewRead(target);
}

/** What the check reads afterwards: the binder the cards went into, or the whole collection (decks: the decks written, see the job). */
export function afterRead(target: ExportTarget, binderId: string | null): TargetRead {
  if (isDeckTarget(target)) return { kind: 'decks' };
  return target.kind !== 'collection' && binderId ? { kind: 'binder', binderId } : { kind: 'collection' };
}

/** The state was read for this target (the dialog reads it before previewing). */
export function stateCovers(state: TargetState, read: TargetRead): boolean {
  const r = state.read;
  if (read.kind === 'decks') return r.kind === 'decks' && !!state.decks && (read.publicIds ?? []).every((id) => !!state.deckCards?.[id]);
  if (r.kind === 'decks') return false;
  if (read.kind === 'binders') return true;
  if (read.kind === 'binder') return (r.kind === 'binder' && r.binderId === read.binderId) || r.kind === 'collection';
  if (read.kind === 'totals') return r.kind === 'totals' || r.kind === 'collection';
  return r.kind === 'collection';
}

/** An export line's key: its print, finish and language (what the items of a page merge by, and a deck target's boards go by). */
export const lineKey = (i: Pick<ExportItem, 'set' | 'cn' | 'finish' | 'lang'>) => copyKey(i.set, i.cn, i.finish, i.lang);

/** An item's key once merged: its line, and its board when it isn't the mainboard (`boards`). */
export const mergedKey = (i: ExportItem, boards = false) => `${lineKey(i)}${boards && boardOf(i) !== MAINBOARD ? `|${boardOf(i)}` : ''}`;

/** The items with the board a deck target gives each (none: the mainboard). */
export function onBoards(items: readonly ExportItem[], boards: DeckBoardChoice | undefined): ExportItem[] {
  if (!boards || !Object.keys(boards).length) return items as ExportItem[];
  return items.map((i) => {
    const b = boards[lineKey(i)];
    return b && b !== MAINBOARD ? { ...i, board: b } : i;
  });
}

/** A target's boards in a fixed order (for its digest), or null when every card goes in the mainboard. */
const boardsFields = (boards: DeckBoardChoice | undefined) => {
  const entries = Object.entries(boards ?? {}).filter(([, b]) => b !== MAINBOARD);
  return entries.length ? entries.sort(([a], [b]) => a.localeCompare(b)) : null;
};

/**
 * Merges items of the same print in the same language (set + collector number + finish + language, whatever their list
 * key), drops empty ones. `boards` (a deck target's plan, its cards on their boards: onBoards): copies for different
 * deck boards stay apart; else the boards are dropped (binders and the collection have none).
 */
export function mergeItems(items: readonly ExportItem[], opts: { boards?: boolean } = {}): ExportItem[] {
  const by = new Map<string, ExportItem>();
  for (const raw of items) {
    if (!(raw.qty > 0)) continue;
    const { board, ...rest } = raw;
    const i: ExportItem = opts.boards && board && board !== MAINBOARD ? { ...rest, board } : rest;
    const key = mergedKey(i, opts.boards);
    const prev = by.get(key);
    by.set(key, prev ? { ...prev, qty: prev.qty + i.qty } : { ...i, key });
  }
  return [...by.values()].sort((a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
}

const removed = (e: CollectionEntry): RemovedEntry => ({
  entryId: e.id,
  cardId: e.card.id,
  name: e.card.name,
  set: e.card.set,
  cn: e.card.cn,
  finish: e.finish,
  qty: e.qty,
  condition: e.condition,
  lang: e.lang,
  isProxy: e.isProxy,
  isAlter: e.isAlter,
  ...(e.binderId ? { binderId: e.binderId } : {}),
});

/** FNV-1a, enough to notice a change between the preview and the run. */
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

const copies = (entries: readonly { qty: number }[]) => entries.reduce((s, e) => s + e.qty, 0);

/** A target's fields in a fixed order (the digest doesn't depend on how the object was built). */
const targetFields = (t: ExportTarget): unknown[] => {
  switch (t.kind) {
    case 'newBinder':
      return [t.accountKey, t.kind, t.name, t.visibility];
    case 'binder':
      return [t.accountKey, t.kind, t.binderId, t.mode];
    case 'collection':
      return [t.accountKey, t.kind, t.mode];
    case 'newDeck':
      return [t.accountKey, t.kind, t.name, t.visibility, t.folderId, boardsFields(t.boards)];
    case 'deck':
      return [t.accountKey, t.kind, t.deckId, t.publicId, boardsFields(t.boards)];
    case 'newFolder':
      return [t.accountKey, t.kind, t.name, t.parentFolderId, t.visibility, groupingFields(t.grouping), boardsFields(t.boards)];
    case 'folder':
      return [t.accountKey, t.kind, t.folderId, t.visibility, groupingFields(t.grouping), boardsFields(t.boards)];
  }
};
const chunks = (n: number, size: number) => (n > 0 ? Math.ceil(n / Math.max(1, size)) : 0);

export function planExport(target: ExportTarget, rawItems: readonly ExportItem[], state: TargetState, ctx: PlanContext): ExportPlan {
  if (isDeckTarget(target)) return planDeckExport(target, rawItems, state, ctx);
  const items = mergeItems(rawItems);
  const add = { prints: items.length, copies: copies(items) };
  const warnings: PlanWarning[] = [];
  const steps: string[] = [];
  const who = ctx.targetName;
  let blocked: string | undefined = stateCovers(state, previewRead(target)) ? undefined : `Read ${who}'s ${target.kind === 'binder' ? 'binder' : 'collection'} first.`;
  let binder = null;
  let targetLabel: string;
  let toRemove: CollectionEntry[] = [];
  let wholeCollection = false;
  let before: number;
  /** A new binder: the account already has a binder of that name. */
  let sameName = false;

  if (target.kind === 'newBinder') {
    targetLabel = `the new binder “${target.name.trim()}”`;
    before = 0;
    if (!target.name.trim()) blocked = 'Give the new binder a name.';
    sameName = state.binders.some((b) => b.name.trim().toLowerCase() === target.name.trim().toLowerCase());
    if (sameName) {
      warnings.push({ level: 'warning', text: `${who} already has a binder named “${target.name.trim()}”: a second one with the same name would be created.` });
    }
    steps.push(`Create the ${target.visibility} binder “${target.name.trim()}” on ${who}`);
  } else if (target.kind === 'binder') {
    binder = state.binders.find((b) => b.id === target.binderId) ?? null;
    targetLabel = binder ? `the binder “${binder.name}”` : 'a binder that no longer exists';
    if (!binder) blocked = `This binder isn't on ${who} any more: read the account again.`;
    const inBinder = state.entries.filter((e) => e.binderId === target.binderId);
    before = copies(inBinder);
    if (target.mode === 'replace') {
      toRemove = inBinder;
      if (inBinder.length) {
        steps.push(`Delete the ${plural(copies(inBinder), 'copy', 'copies')} now in ${targetLabel}`);
        warnings.push({
          level: 'danger',
          text: `Binder cards are collection cards on this site: if you confirm, the ${plural(copies(inBinder), 'copy', 'copies')} now in ${targetLabel} will be deleted from ${who}'s collection, not just taken out of the binder.`,
        });
      }
    }
  } else {
    targetLabel = `${who}'s collection`;
    before = state.read.kind === 'collection' ? copies(state.entries) : (state.totals?.copies ?? 0);
    if (target.mode === 'replace') {
      toRemove = state.entries;
      wholeCollection = true;
      if (state.entries.length) {
        steps.push(`Delete ${who}'s whole collection: ${plural(before, 'copy', 'copies')}, binders' cards included`);
        warnings.push({
          level: 'danger',
          text: `If you confirm, every card of ${who}'s collection will be deleted (${plural(before, 'copy', 'copies')}), including the cards in binders. Only the cards of this export would be left.`,
        });
      }
    }
  }

  const single = ctx.limits.oneByOne ? items.filter(ctx.limits.oneByOne).length : 0;
  const csvImports = chunks(items.length - single, ctx.limits.importRows);
  const imports = csvImports + single;
  if (items.length) {
    steps.push(
      `Add ${plural(add.copies, 'copy', 'copies')} to ${target.kind === 'collection' ? `${who}'s collection, not in a binder` : targetLabel}, Near Mint, each card in its language${csvImports > 1 ? `, in ${csvImports} imports` : ''}${single ? `; the ${plural(copies(items.filter(ctx.limits.oneByOne!)), 'copy', 'copies')} in another language than English one by one, to keep ${copies(items.filter(ctx.limits.oneByOne!)) === 1 ? 'its' : 'their'} exact print` : ''}`,
    );
  } else {
    blocked ??= 'Nothing to export.';
  }
  steps.push(target.kind === 'collection' ? `Read ${who}'s collection again and check every copy` : `Read the binder again and check every copy`);

  if (ctx.sourceAccountKey && ctx.sourceAccountKey === target.accountKey) {
    warnings.push({
      level: 'warning',
      text: `${who} is the account you're comparing. Binder cards are collection cards, so if you confirm, the exported cards will become part of its collection: “Missing from collection” cards would stop being missing, and “Not in any deck” cards would then be in it twice.`,
    });
  }

  const removeCopies = copies(toRemove);
  const after = target.kind === 'collection' ? (wholeCollection ? 0 : before) + add.copies : (target.kind === 'binder' && target.mode === 'replace' ? 0 : before) + add.copies;
  const writes =
    (target.kind === 'newBinder' ? 1 : 0) + (wholeCollection ? (toRemove.length ? 1 : 0) : chunks(toRemove.length, ctx.limits.removeEntries)) + imports;
  // The export's own reads: the binder list, then (before) what the target needs, and (after) the binder or the collection.
  const pages = (entries: number) => Math.max(1, chunks(entries, ctx.limits.pageSize));
  const collectionEntries = state.read.kind === 'collection' ? state.entries.length : (state.totals?.entries ?? 0);
  const targetEntries = target.kind === 'binder' ? state.entries.filter((e) => e.binderId === target.binderId).length : 0;
  // Before: the binder, or every page of the collection (only the changes since the saved snapshot when there is one).
  const beforePages = target.kind === 'newBinder' ? 0 : target.kind === 'binder' ? pages(targetEntries) : ctx.savedCollection ? 1 : pages(collectionEntries);
  // Check: the binder as it is after, or only the collection's changes since "before".
  const checkPages = target.kind === 'binder' ? pages((target.mode === 'replace' ? 0 : targetEntries) + items.length) : pages(items.length);
  const reads = 1 + beforePages + checkPages;

  // What the run must find unchanged: what the plan read of the binders (the binder targeted and
  // its name, or whether a binder has the new one's name), and every entry it deletes. Nothing
  // else: an export made just before to another binder of the account (several targets) doesn't
  // change this one.
  const binderFacts =
    target.kind === 'binder' ? (binder ? [binder.id, binder.name] : null) : target.kind === 'newBinder' ? sameName : null;
  const digest = hash(JSON.stringify([targetFields(target), items.map((i) => [i.key, i.qty]), binderFacts, toRemove.map((e) => [e.id, e.qty]).sort()]));

  return {
    target,
    binder,
    targetLabel,
    items,
    add,
    remove: { entries: toRemove.map(removed), copies: removeCopies, wholeCollection },
    before,
    after,
    steps,
    writes,
    reads,
    requests: { before: beforePages, write: writes, check: checkPages },
    warnings,
    digest,
    ...(blocked ? { blocked } : {}),
  };
}

const n = (v: number) => v.toLocaleString('en-CA');
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const parentOf = (path: string) => path.slice(0, path.lastIndexOf('/'));

/**
 * The folders inside `top` that a folder export's decks go in (parents first), each one the
 * account has already (`find`, by path, any case) or one to make, and each deck's folder (its full
 * path; unset: `top` itself). A folder's path builds on its parent's own (its case kept).
 */
function placeDecks(top: string, list: readonly FolderDeck[], find: (path: string) => DeckFolder | null) {
  const by = new Map<string, { id: string | null; path: string; create: boolean }>();
  const placed = list.map((d) => {
    let at = top;
    for (const seg of d.folder) {
      const want = `${at}/${seg}`;
      let f = by.get(want.toLowerCase());
      if (!f) {
        const found = find(want);
        f = found ? { id: found.id, path: found.path, create: false } : { id: null, path: want, create: true };
        by.set(want.toLowerCase(), f);
      }
      at = f.path;
    }
    return { ...d, ...(at !== top ? { at } : {}) };
  });
  // Parents first (the order they were met in, otherwise).
  const folders = [...by.values()].sort((a, b) => a.path.split('/').length - b.path.split('/').length);
  return { folders, placed };
}
/** Copies in a deck as the deck list says (every board; the mainboard count includes the commanders). */
const listedSize = (d: DeckSummary) => d.mainboardCount + d.sideboardCount + d.maybeboardCount;
const contentSize = (c: DeckContent) => c.cards.reduce((s, x) => s + x.qty, 0);

/**
 * A deck item is added on its own, by its card id: a print the text would take as the English one (`oneByOne`), or a
 * card for a board no text reaches: the import text fills the mainboard only, and the site's bulk edit (`textBoards`)
 * every board but the commanders.
 */
export const addedById = (i: ExportItem, oneByOne: (i: ExportItem) => boolean, textBoards?: readonly string[]) =>
  oneByOne(i) || (boardOf(i) !== MAINBOARD && !textBoards?.includes(boardOf(i)));

/**
 * The print language a card arrives in, in a deck: its own for a print added by card id, else the
 * English print (a text has no language).
 */
export const deckPrintLang = (i: ExportItem, oneByOne: (i: ExportItem) => boolean) => (oneByOne(i) ? langOf({ lang: i.printLang }) : 'en');
/** A deck print: set|cn|finish|print language (a deck has no Language field). */
export const deckKey = (set: string, cn: string, finish: string, printLang: string) => `${set.toLowerCase()}|${cn}|${finish}|${printLang}`;

/** Items merged by the print they become in a deck, board by board (two Language fields of one print are one deck card). */
export function mergeForDeck(items: readonly ExportItem[], oneByOne: (i: ExportItem) => boolean): ExportItem[] {
  const by = new Map<string, ExportItem>();
  for (const i of items) {
    if (!(i.qty > 0)) continue;
    const lang = deckPrintLang(i, oneByOne);
    const board = boardOf(i);
    const key = `${deckKey(i.set, i.cn, i.finish, lang)}${board !== MAINBOARD ? `|${board}` : ''}`;
    const prev = by.get(key);
    by.set(key, prev ? { ...prev, qty: prev.qty + i.qty } : { ...i, key, lang });
  }
  return [...by.values()].sort((a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
}

/** Copies per board, in a deck's order (commanders, mainboard, sideboard, maybeboard…); the mainboard alone when empty. */
export function boardCopies(items: readonly ExportItem[]): [board: string, copies: number][] {
  const by = new Map<string, number>([[MAINBOARD, 0]]);
  for (const i of items) by.set(boardOf(i), (by.get(boardOf(i)) ?? 0) + i.qty);
  return [...by.entries()].filter(([b, c]) => c > 0 || (b === MAINBOARD && by.size === 1)).sort(([a], [b]) => boardRank(a) - boardRank(b) || a.localeCompare(b));
}

/** A deck print as a step says it: "WOE #262", "MH3 #139 foil", "XLN #65 in French". */
const printWords = (i: ExportItem) =>
  `${i.set.toUpperCase()} #${i.cn}${i.finish === 'foil' ? ' foil' : i.finish === 'etched' ? ' etched' : ''}${langOf(i) !== 'en' ? ` in ${langLabel(langOf(i))}` : ''}`;

/**
 * Why a deck's cards can't all be put where asked, or null: a card added on its own (by its card id) meets another of
 * its name in its board, already in the deck or coming with the export. Moxfield keeps one print of each card in a
 * board (unless its user allows several printings), and its add-card call on a name already there sets that entry's
 * quantity, keeping its print and finish: the user's export of 2026-12-11 left Smelted Chargebug foil ×2 from foil ×1
 * then non-foil ×2, and only the VOW #269 of Plains VOW #269 then WOE #262, both in the maybeboard.
 */
function boardClash(deck: string, items: readonly ExportItem[], before: readonly { board: string; card: { name: string } }[], byId: (i: ExportItem) => boolean): string | null {
  for (const i of items) {
    if (!byId(i)) continue;
    const board = boardOf(i);
    const where = boardWord(board);
    if (before.some((c) => c.board === board && sameName(c.card.name, i.name))) {
      return `“${deck}” already has ${i.name} in its ${where}, and a deck keeps one print of each card in a board: Tithies can't add ${printWords(i)} there. Put it in another board.`;
    }
    const same = items.filter((x) => x !== i && boardOf(x) === board && sameName(x.name, i.name));
    if (same.length) {
      return `${i.name} would go in the ${where} of “${deck}” as ${[i, ...same].map(printWords).join(' and ')}, but a deck keeps one print of each card in a board, in one finish: put all but one of them in another board.`;
    }
  }
  return null;
}

/**
 * A card of an existing deck (on one of these boards: those its bulk edit holds) that a bulk edit wouldn't give back as
 * it is, and why; `adding`: the cards the export puts in by text, which can make a print's second finish. A bulk edit
 * saves every board's cards again from their texts, which have no language (a Japanese Soltari Lancer came back
 * English), keep one finish of a print a board holds twice (Smelted Chargebug foil ×1 and non-foil ×2 came back foil
 * ×3: both on an existing deck, 2026-12-11), and show no proxy nor alteration.
 */
export function boardsLosing(
  cards: readonly DeckCard[],
  boards: ReadonlySet<string>,
  adding: readonly ExportItem[] = [],
): { name: string; board: string; why: string; adding: boolean } | null {
  const on = cards.filter((c) => boards.has(c.board));
  for (const c of on) {
    const lang = langOf({ lang: c.card.lang });
    if (lang !== 'en') return { name: c.card.name, board: c.board, why: `in ${langLabel(lang)}`, adding: false };
    if (c.isProxy) return { name: c.card.name, board: c.board, why: 'as a proxy', adding: false };
    if (c.isAlter) return { name: c.card.name, board: c.board, why: 'altered', adding: false };
  }
  // Two finishes of one print in a board, once the cards are in.
  const finishes = new Map<string, { name: string; board: string; set: Set<string>; added: boolean }>();
  const note = (board: string, set: string, cn: string, finish: string, name: string, added: boolean) => {
    const k = `${board}|${set.toLowerCase()}|${cn}`;
    const f = finishes.get(k) ?? { name, board, set: new Set<string>(), added: false };
    if (!f.set.has(finish) && f.set.size) f.added ||= added;
    f.set.add(finish);
    finishes.set(k, f);
  };
  for (const c of on) note(c.board, c.card.set, c.card.cn, c.finish, c.card.name, false);
  for (const i of adding) if (boards.has(boardOf(i))) note(boardOf(i), i.set, i.cn, i.finish, i.name, true);
  for (const f of finishes.values()) if (f.set.size > 1) return { name: f.name, board: f.board, why: 'in two finishes', adding: f.added };
  return null;
}

/** "2 in its mainboard and 1 in its sideboard". */
const boardList = (items: readonly ExportItem[]) => {
  const parts = boardCopies(items).map(([b, c]) => `${n(c)} in its ${boardWord(b)}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : (parts[0] ?? '');
};

/** "3 copies in its mainboard", "3 copies: 2 in its mainboard and 1 in its sideboard". */
function inBoards(items: readonly ExportItem[]): string {
  const by = boardCopies(items);
  const all = items.reduce((s, i) => s + i.qty, 0);
  if (by.length === 1) return `${plural(all, 'copy', 'copies')} in its ${boardWord(by[0][0])}`;
  return `${plural(all, 'copy', 'copies')}: ${boardList(items)}`;
}

/**
 * A deck export: a new deck, an existing deck (its cards stay), or a deck folder (new or existing)
 * with one deck per group. The cards are added to the mainboard. A deck that would hold more cards
 * than the site shows refuses the export.
 */
function planDeckExport(target: DeckTarget, rawItems: readonly ExportItem[], state: TargetState, ctx: PlanContext): ExportPlan {
  // Each card in the board this target gives it.
  const items = mergeItems(onBoards(rawItems, target.boards), { boards: true });
  const add = { prints: items.length, copies: copies(items) };
  const warnings: PlanWarning[] = [];
  const steps: string[] = [];
  const who = ctx.targetName;
  const lim = ctx.limits.deck;
  let blocked: string | undefined = !lim ? "Tithies can't export to decks on this site." : stateCovers(state, previewRead(target)) ? undefined : `Read ${who}'s decks first.`;
  const oneByOne = lim?.oneByOne ?? (() => false);
  const textBoards = lim?.textBoards;
  const byId = (i: ExportItem) => addedById(i, oneByOne, textBoards);
  /** Goes in with the deck's bulk edit: a card for another board than the mainboard that a text reaches. */
  const byBulk = (i: ExportItem) => !!textBoards && boardOf(i) !== MAINBOARD && !byId(i);
  const maxCards = lim?.maxCards ?? Number.POSITIVE_INFINITY;
  const maxAdd = lim?.maxAddQty ?? Number.POSITIVE_INFINITY;
  const decks = state.decks ?? [];
  const folders = state.folders ?? [];
  let targetLabel = '';
  let folder: ExportPlan['folder'];
  let groups: { name: string; items: ExportItem[]; existing: DeckSummary | null; folder?: string }[] = [];
  /** Folder exports: the folders inside the target folder the decks go in. */
  let subfolders: NonNullable<ExportPlan['folders']> = [];
  /** What the run must find unchanged (see the digest below). */
  let facts: unknown = null;
  const isFolder = target.kind === 'newFolder' || target.kind === 'folder';

  switch (target.kind) {
    case 'newDeck': {
      const name = target.name.trim();
      const f = target.folderId ? (folders.find((x) => x.id === target.folderId) ?? null) : null;
      targetLabel = `the new deck “${name}”`;
      if (!name) blocked ??= 'Give the new deck a name.';
      else if (lim?.nameLength && (name.length < lim.nameLength.min || name.length > lim.nameLength.max)) {
        blocked ??= `A deck name has ${lim.nameLength.min} to ${lim.nameLength.max} characters: this one has ${name.length}.`;
      }
      if (target.folderId && !f) blocked ??= `This folder isn't on ${who} any more: read the account again.`;
      if (f) folder = { id: f.id, path: f.path, create: false };
      const same = decks.some((d) => (d.folderId ?? null) === (target.folderId ?? null) && sameName(d.name, name));
      if (same) warnings.push({ level: 'warning', text: `${who} already has a deck named “${name}”${f ? ' in this folder' : ''}: a second one with the same name would be created.` });
      groups = [{ name, items, existing: null }];
      facts = [f?.path ?? null, same];
      break;
    }
    case 'deck': {
      const d = decks.find((x) => x.id === target.deckId && x.publicId === target.publicId) ?? null;
      targetLabel = d ? `the deck “${d.name}”` : 'a deck that no longer exists';
      if (!d) blocked ??= `This deck isn't on ${who} any more: read the account again.`;
      if (d) groups = [{ name: d.name, items, existing: d }];
      facts = d ? [d.id, d.lastUpdatedAt] : null;
      break;
    }
    case 'newFolder': {
      const name = target.name.trim();
      const parent = target.parentFolderId ? (folders.find((x) => x.id === target.parentFolderId) ?? null) : null;
      const path = parent ? `${parent.path}/${name}` : name;
      targetLabel = `the new folder “${path}”`;
      if (!name) blocked ??= 'Give the new folder a name.';
      else {
        const problem = lim?.newFolder?.(parent?.path ?? null, name);
        if (problem) blocked ??= problem;
      }
      if (target.parentFolderId && !parent) blocked ??= `The folder to put it in isn't on ${who} any more: read the account again.`;
      const exists = folders.some((f) => sameName(f.path, path));
      if (exists) blocked ??= `${who} already has a folder “${path}”: pick it as an existing folder instead.`;
      folder = { id: null, path, create: true };
      // A new folder: every folder inside it is new too.
      const { folders: inside, placed } = placeDecks(path, folderDecks(items, target.grouping, path), () => null);
      subfolders = inside;
      groups = placed.map((g) => ({ name: g.name, items: g.items, existing: null, ...(g.at ? { folder: g.at } : {}) }));
      facts = [parent?.path ?? null, exists];
      steps.push(`Create the folder “${path}” on ${who}`);
      break;
    }
    case 'folder': {
      const f = folders.find((x) => x.id === target.folderId) ?? null;
      targetLabel = f ? `the folder “${f.path}”` : 'a folder that no longer exists';
      if (!f) blocked ??= `This folder isn't on ${who} any more: read the account again.`;
      if (f) {
        folder = { id: f.id, path: f.path, create: false };
        // The folders inside it it already has are used; a deck of a group's name in its folder gets the group's cards.
        const { folders: inside, placed } = placeDecks(f.path, folderDecks(items, target.grouping, f.path), (path) => folders.find((x) => sameName(x.path, path)) ?? null);
        subfolders = inside;
        groups = placed.map((g) => {
          const home = g.at ? (inside.find((x) => x.path === g.at)?.id ?? null) : f.id;
          // That folder's own decks only (not those of the folders in it), the same one every time for a name.
          const same = home ? decks.filter((d) => d.folderId === home && sameName(d.name, g.name)).sort((a, b) => a.id.localeCompare(b.id)) : [];
          const label = g.at ? `The folder “${g.at}”` : 'The folder';
          if (same.length > 1) warnings.push({ level: 'info', text: `${label} has ${same.length} decks named “${g.name}”: the cards go into the first one.` });
          return { name: g.name, items: g.items, existing: same[0] ?? null, ...(g.at ? { folder: g.at } : {}) };
        });
      }
      facts = [f?.path ?? null, subfolders.map((x) => x.id), groups.map((g) => (g.existing ? [g.existing.id, g.existing.lastUpdatedAt] : null))];
      break;
    }
  }

  if (isFolder && items.some((i) => !i.group)) {
    blocked ??= "Tithies needs each card's set, rarity and color identity (read from Scryfall) to split the cards into decks: wait for them, or try again.";
  }
  if (groups.length > MAX_FOLDER_DECKS) blocked ??= `That would make ${n(groups.length)} decks: at most ${MAX_FOLDER_DECKS} in one export. Split the cards into fewer groups.`;
  const made = subfolders.filter((f) => f.create);
  if (made.length > MAX_FOLDER_DECKS) blocked ??= `That would make ${n(made.length)} folders: at most ${MAX_FOLDER_DECKS} in one export. Make folders of fewer levels.`;
  // The folders made inside must be ones the site takes (their names, and their paths' length).
  for (const f of made) {
    const problem = lim?.newFolder?.(parentOf(f.path), lastSegment(f.path));
    if (problem) {
      blocked ??= `The folder “${lastSegment(f.path)}” in “${parentOf(f.path)}”: ${problem}`;
      break;
    }
  }
  // The names a folder export makes up (from its name formats) must fit too.
  const len = lim?.nameLength;
  const badName = isFolder && len ? groups.find((g) => g.name.trim().length < len.min || g.name.trim().length > len.max) : undefined;
  if (badName) blocked ??= `The deck “${badName.name}” would have a name of ${badName.name.trim().length} characters: a deck name has ${len!.min} to ${len!.max}. Split that group another way, or change its name format.`;
  // Cards for another board: a board the site takes, each added by its card id (looked up before the preview).
  const boards = new Set([MAINBOARD, ...(lim?.boards ?? [])]);
  const badBoard = items.find((i) => !boards.has(boardOf(i)));
  if (badBoard) blocked ??= `${badBoard.name} is set to go in the ${boardWord(boardOf(badBoard))}: Tithies can't add cards to that board on this site.`;
  const noId = items.filter((i) => boardOf(i) !== MAINBOARD && byId(i) && !lim?.hasCardId?.(i));
  if (noId.length) {
    const names = noId.slice(0, 3).map((i) => `${i.name} (${i.set.toUpperCase()} #${i.cn})`).join(', ');
    blocked ??= `Tithies couldn't find the site's card for ${names}${noId.length > 3 ? ` and ${n(noId.length - 3)} more` : ''}, so ${noId.length === 1 ? 'it' : 'they'} can only go in the mainboard: put ${noId.length === 1 ? 'it' : 'them'} back there.`;
  }

  const commanderFormats = new Set(lim?.commanderFormats ?? []);
  /** Why a deck can't be made as asked: too big (or too many copies at once), commanders without a Commanders board, a card twice in a board. */
  const overKind = new Map<string, 'size' | 'commanders' | 'clash'>();
  const deckPlans: DeckPlan[] = groups.map((g) => {
    const dItems = mergeForDeck(g.items, oneByOne);
    const c = copies(dItems);
    const content = g.existing ? state.deckCards?.[g.existing.publicId] : undefined;
    const now = g.existing ? (content ? contentSize(content) : listedSize(g.existing)) : 0;
    const after = now + c;
    let over: string | undefined;
    if (content?.tooBig) over = `“${g.name}” already has more cards than a deck shows (over ${n(maxCards)}): Tithies couldn't check it.`;
    else if (after > maxCards) over = `“${g.name}” would have ${n(after)} cards${g.existing ? ` (${n(now)} now)` : ''}: a deck shows at most ${n(maxCards)}.`;
    const big = dItems.find((i) => byId(i) && i.qty > maxAdd);
    if (!over && big) {
      const why = boardOf(big) !== MAINBOARD ? `for its ${boardWord(boardOf(big))}` : 'in another language than English';
      over = `“${g.name}”: ${big.name} has ${n(big.qty)} copies ${why}, and Tithies adds at most ${n(maxAdd)} of those at once.`;
    }
    // Commanders: a new deck that gets some is made a commander deck; an existing one must be one (a deck of another
    // format has no Commanders board: none of the user's 142 decks of no format had a commander, 2026-12-11).
    const commanders = dItems.some((i) => boardOf(i) === COMMANDERS);
    const format = commanders && !g.existing && lim?.commanderFormat ? lim.commanderFormat : undefined;
    if (over) overKind.set(g.name, 'size');
    if (!over && commanders && g.existing && !commanderFormats.has(g.existing.format) && !g.existing.commanders.length) {
      over = `“${g.name}” isn't a commander deck (its format: ${g.existing.format || 'none'}), so it has no Commanders board.`;
      overKind.set(g.name, 'commanders');
    }
    const clash = !over && lim?.onePrintPerBoard ? boardClash(g.name, dItems, content?.cards ?? [], byId) : null;
    if (clash) {
      over = clash;
      overKind.set(g.name, 'clash');
    }
    // The bulk edit saves every board from its text: an existing deck's cards must all come back as they are.
    const bulk = dItems.some(byBulk);
    const losing = bulk && g.existing && content ? boardsLosing(content.cards, new Set(textBoards), dItems.filter((i) => !byId(i))) : null;
    if (!over && losing) {
      const where = [...new Set(dItems.filter(byBulk).map((i) => boardWord(boardOf(i))))].join(' and ');
      over = `“${g.name}” ${losing.adding ? 'would have' : 'has'} ${losing.name} ${losing.why} in its ${boardWord(losing.board)}, which a bulk edit of its boards would change, so Tithies can't put cards in its ${where}. Put them in its mainboard, or in a new deck.`;
      overKind.set(g.name, 'clash');
    }
    return {
      name: g.name,
      ...(g.folder ? { folder: g.folder } : {}),
      existing: g.existing ? { id: g.existing.id, publicId: g.existing.publicId } : null,
      ...(format ? { format } : {}),
      ...(bulk ? { bulk: true as const } : {}),
      items: dItems,
      copies: c,
      before: now,
      after,
      ...(over ? { over } : {}),
    };
  });
  const overs = deckPlans.filter((d) => d.over);
  if (overs.length) {
    const kinds = new Set(overs.map((d) => overKind.get(d.name) ?? 'size'));
    // A card twice in a board says what to do itself.
    const hint = kinds.has('commanders')
      ? ' Put the commanders in another board, or pick a commander deck.'
      : kinds.has('size')
        ? isFolder
          ? ' Split them into more groups, or take cards out of the export.'
          : ' Take cards out of the export, or export to a deck folder split into several decks.'
        : '';
    const many = kinds.size === 1 && kinds.has('size') ? 'are too big' : "can't be made as asked";
    blocked ??= `${overs.length === 1 ? overs[0].over : `${overs.length} decks ${many}: ${overs.slice(0, 3).map((d) => d.over).join(' ')}${overs.length > 3 ? ' …' : ''}`}${hint}`;
  }
  if (!items.length) blocked ??= 'Nothing to export.';

  // The steps: each deck when there are few, else what they add up to (the Decks list has them all).
  const visibility = target.kind === 'deck' ? '' : `${target.visibility} `;
  const created = deckPlans.filter((d) => !d.existing);
  const into = deckPlans.filter((d) => d.existing);
  const what = (d: DeckPlan) => plural(d.copies, 'copy', 'copies');
  if (made.length && made.length <= 6) for (const f of made) steps.push(`Create the folder “${f.path}”`);
  else if (made.length) {
    steps.push(`Create ${plural(made.length, 'folder')} inside “${folder?.path ?? ''}”: ${made.slice(0, 3).map((f) => `“${f.path.slice((folder?.path.length ?? -1) + 1)}”`).join(', ')}… (see Decks below)`);
  }
  const where = subfolders.length ? 'its folder' : 'the folder';
  const onlyMain = items.every((i) => boardOf(i) === MAINBOARD);
  const kind = (d: DeckPlan) => (d.format ? `${visibility}commander deck` : `${visibility}deck`);
  if (deckPlans.length <= 6) {
    for (const d of deckPlans) {
      const at = d.folder ?? folder?.path;
      if (!d.existing) steps.push(`Create the ${kind(d)} “${d.name}”${at ? ` in the folder “${at}”` : ''}, with ${inBoards(d.items)}`);
      else if (boardCopies(d.items).length === 1) steps.push(`Add ${what(d)} to the ${boardWord(boardOf(d.items[0] ?? {}))} of “${d.name}”${isFolder ? ` (already in ${where})` : ''} (its cards stay)`);
      else steps.push(`Add ${what(d)} to “${d.name}”${isFolder ? ` (already in ${where})` : ''}, ${boardList(d.items)} (its cards stay)`);
    }
  } else {
    if (created.length) steps.push(`Create ${plural(created.length, `${visibility}deck`)} in the folder${subfolders.length ? 's' : ''}, ${plural(copies(created.flatMap((d) => d.items)), 'copy', 'copies')} in all (see Decks below)`);
    if (into.length) steps.push(`Add ${plural(copies(into.flatMap((d) => d.items)), 'copy', 'copies')} to the ${onlyMain ? 'mainboard' : 'boards'} of the ${plural(into.length, 'deck')} already in ${where} with the same name`);
  }
  const single = deckPlans.reduce((s, d) => s + copies(d.items.filter(oneByOne)), 0);
  const elsewhere = deckPlans.reduce((s, d) => s + copies(d.items.filter((i) => boardOf(i) !== MAINBOARD && byId(i) && !oneByOne(i))), 0);
  const inBulk = deckPlans.filter((d) => d.bulk);
  const otherLanguage = items.some((i) => langOf(i) !== deckPrintLang(i, oneByOne));
  if (items.length) {
    const byIdBoards = [...new Set(items.filter((i) => boardOf(i) !== MAINBOARD && byId(i) && !oneByOne(i)).map((i) => boardWord(boardOf(i))))].join(' and ');
    const bulkBoards = [...new Set(items.filter(byBulk).map((i) => boardWord(boardOf(i))))].join(' and ');
    steps.push(
      `Each card goes in as its exact print and finish${
        inBulk.length
          ? `; with those for the ${bulkBoards}, every board's cards go in with one bulk edit of ${inBulk.length === 1 ? 'the deck' : 'each deck'} (${
              inBulk.every((d) => !d.existing)
                ? 'made empty for it, every printing kept apart'
                : "its boards read just before and saved back with the cards added, only if they show its cards exactly as read"
            })`
          : ''
      }${single ? `; the ${plural(single, 'copy', 'copies')} in another language than English one by one, to keep ${single === 1 ? 'its' : 'their'} exact print` : ''}${
        elsewhere ? `; the ${plural(elsewhere, 'copy', 'copies')} for the ${byIdBoards} one by one` : ''
      }${otherLanguage ? '. A deck has no Language field: a copy whose Language differs from its print goes in as its print' : ''}`,
    );
  }
  steps.push(deckPlans.length > 1 ? 'Read each deck again and check every copy' : 'Read the deck again and check every copy');

  if (ctx.sourceAccountKey && ctx.sourceAccountKey === target.accountKey) {
    warnings.push({
      level: 'warning',
      text: `${who} is the account you're comparing. Once its decks are synced again, the exported cards count as cards of its decks: “Not in any deck” cards would stop being so, and the cards it doesn't own would be needed once more (“Missing from collection”).`,
    });
  }

  // Writes: the folder and the folders inside, then per deck its creation (with the first import text) or its imports, and one per card added by id.
  let writes = (folder?.create ? 1 : 0) + made.length;
  let versionReads = 0;
  let textReads = 0;
  for (const d of deckPlans) {
    // The mainboard by import text (a new deck's in its creation); with a bulk edit, every board's cards in that (a
    // new deck made empty for it; an existing deck's boards read first).
    const main = d.items.filter((i) => !byId(i) && !byBulk(i)).length;
    const text = d.bulk ? 0 : chunks(main, lim?.importLines ?? 1000);
    const one = d.items.filter(byId).length;
    const w = (d.existing ? text : 1 + Math.max(0, text - 1)) + (d.bulk ? 1 : 0) + one;
    if (d.bulk && d.existing) textReads++;
    writes += w;
    // A new deck's next change needs its id and version: read once, in case its creation didn't say.
    if (!d.existing && w > 1) versionReads++;
  }
  const beforeReads = 2 + deckPlans.filter((d) => d.existing).length;
  // The bulk edits' reads happen among the writes: counted with the version reads.
  versionReads += textReads;
  const checkReads = deckPlans.length;

  // What the run must find unchanged: the deck or folder targeted (and the decks of the folder it
  // adds to), and whether the names it creates are taken.
  const digest = hash(JSON.stringify([targetFields(target), items.map((i) => [i.key, i.qty, i.group ? [i.group.set, i.group.rarity, i.group.colors] : null]), facts]));

  return {
    target,
    binder: null,
    targetLabel,
    items,
    add,
    remove: { entries: [], copies: 0, wholeCollection: false },
    decks: deckPlans,
    ...(folder ? { folder } : {}),
    ...(subfolders.length ? { folders: subfolders } : {}),
    before: deckPlans.reduce((s, d) => s + d.before, 0),
    after: deckPlans.reduce((s, d) => s + d.after, 0),
    steps,
    writes,
    reads: beforeReads + versionReads + checkReads,
    requests: { before: beforeReads, write: writes, check: checkReads + versionReads },
    warnings,
    digest,
    ...(blocked ? { blocked } : {}),
  };
}
