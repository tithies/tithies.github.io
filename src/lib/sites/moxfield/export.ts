/** How an export is made on Moxfield: the writes, and their sizes. */
import type { SiteExporter } from '@/lib/export/exporters';
import { MOX_COLLECTION_PAGE_SIZE } from './constants';
import type { ExportItem } from '@/lib/export/types';
import type { SiteMutation } from '@/lib/sites/types';
import { MOX_LANGUAGE_NAMES, toMoxCsv } from './csv';
import { isEnglish, langOf } from '@/lib/cards/languages';
import { MOX_ENGLISH_ID, MOX_LANGUAGES } from './languages';
import { moxfieldCardFor } from './cards';
import { DECK_SECTIONS, deckBoardsText, deckFillBoards } from './deck-text';
import { DECK_EXPORT_BOARDS, DECK_TEXT_BOARDS, MAX_BULK_REMOVE, MAX_DECK_ADD_QUANTITY, MAX_DECK_NAME, MIN_DECK_NAME, newFolderProblem } from './mutations';

/** Rows per CSV import (kept small: one failed import loses little). */
export const IMPORT_ROWS = 500;

/**
 * Most cards a Moxfield deck holds: past 1,000 it keeps the cards but shows only 1,000, on its
 * page and in its API (`isTooBeaucoup`, verified 2026-11-24), so Tithies couldn't check them.
 */
export const DECK_MAX_CARDS = 1000;
/** Deck import text lines per request (a deck holds at most 1,000 cards: one request). */
export const DECK_IMPORT_LINES = 1000;

export { deckLine, deckText } from './deck-text';

const chunk = <T>(list: readonly T[], size: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
};

/**
 * Moxfield's CSV import picks a print by set + number only: its English card object, whatever
 * the Language column says (verified 2026-11-18: a French IKO #2 Farfinder came in as the English
 * print with Language French). A print in another language is added by its card id instead.
 */
export const addsOneByOne = (i: ExportItem): boolean => !isEnglish(i.printLang) && hasCardId(i);

/** The item has Moxfield's card id (what adds that very print, one card at a time). */
export const hasCardId = (i: ExportItem): boolean => /^[A-Za-z0-9_-]{1,64}$/.test(i.cardId);

/**
 * Moxfield's deck formats with a Commanders board (its formats' `usesCommander`, read from its web app 2026-12-11; the
 * ids whose names were certain), and the one a new deck with commanders is made in.
 */
export const COMMANDER_FORMATS = ['commander', 'commanderPrecons', 'pauperEdh', 'oathbreaker', 'centurion', 'conquest', 'leviathan', 'pendragon', 'tinyLeaders', 'duelCommanderRussian'];
export const COMMANDER_FORMAT = 'commander';

const languageId = (lang: string) => MOX_LANGUAGES.find((l) => l.code === lang)?.id ?? MOX_ENGLISH_ID;

export const moxfieldExporter: SiteExporter = {
  limits: {
    importRows: IMPORT_ROWS,
    removeEntries: MAX_BULK_REMOVE,
    pageSize: MOX_COLLECTION_PAGE_SIZE,
    oneByOne: addsOneByOne,
    // The import text has no language either: a print in another language goes by its card id.
    deck: {
      maxCards: DECK_MAX_CARDS,
      maxAddQty: MAX_DECK_ADD_QUANTITY,
      importLines: DECK_IMPORT_LINES,
      oneByOne: addsOneByOne,
      newFolder: newFolderProblem,
      nameLength: { min: MIN_DECK_NAME, max: MAX_DECK_NAME },
      // The commanders and sideboard under their headings in the import text; the maybeboard (no heading) in a new
      // deck's bulk edit, or one by one.
      boards: DECK_EXPORT_BOARDS.filter((b) => b !== 'mainboard'),
      sections: DECK_SECTIONS.map(([b]) => b),
      freshBoards: DECK_TEXT_BOARDS,
      hasCardId,
      // Seen on the user's export of 2026-12-11 (plan.ts boardClash).
      onePrintPerBoard: true,
      commanderFormats: COMMANDER_FORMATS,
      commanderFormat: COMMANDER_FORMAT,
    },
  },
  decks: {
    createFolder: (path) => ({ site: 'moxfield', op: 'createDeckFolder', name: path.trim() }),
    createDeck: (name, visibility, folderId, items, format) => ({
      site: 'moxfield',
      op: 'createDeck',
      name: name.trim(),
      visibility,
      importText: deckBoardsText(items),
      ...(folderId ? { folderId } : {}),
      ...(format && format !== 'none' ? { format } : {}),
    }),
    importIntoDeck: (deck, items) => ({ site: 'moxfield', op: 'importDeck', deckId: deck.id, publicId: deck.publicId, version: deck.version, importText: deckBoardsText(items) }),
    addToDeck: (deck, i) => ({
      site: 'moxfield',
      op: 'addDeckCard',
      deckId: deck.id,
      publicId: deck.publicId,
      version: deck.version,
      cardId: i.cardId,
      quantity: i.qty,
      finish: i.finish,
      ...(i.board && i.board !== 'mainboard' ? { board: i.board } : {}),
    }),
    cardIdOf: (scryfallId) => moxfieldCardFor(scryfallId),
    fill: (deck, items) => ({ site: 'moxfield', op: 'bulkEditDeck', publicId: deck.publicId, version: deck.version, boards: deckFillBoards(items) }),
  },
  // The rows of its own collection import (importCsv): a print in another language comes in as the English one, its
  // Language column set (verified 2026-11-18), unlike Tithies' own export, which adds those by card id.
  csvFile: (items) => toMoxCsv(items.map((i) => ({ qty: i.qty, name: i.name, set: i.set, cn: i.cn, finish: i.finish, language: MOX_LANGUAGE_NAMES[langOf(i)] ?? 'English' }))),
  createBinder: (name, visibility) => ({ site: 'moxfield', op: 'createBinder', name: name.trim(), visibility }),
  removeEntries: (ids) => chunk(ids, MAX_BULK_REMOVE).map((entryIds) => ({ site: 'moxfield', op: 'bulkRemove', entryIds })),
  deleteCollection: () => ({ site: 'moxfield', op: 'deleteCollection' }),
  importItems: (items, binderId) => {
    const csv: SiteMutation[] = chunk(
      items.filter((i) => !addsOneByOne(i)),
      IMPORT_ROWS,
    ).map((rows) => ({
      site: 'moxfield',
      op: 'importCsv',
      csv: toMoxCsv(rows.map((i) => ({ qty: i.qty, name: i.name, set: i.set, cn: i.cn, finish: i.finish, language: MOX_LANGUAGE_NAMES[langOf(i)] ?? 'English' }))),
      ...(binderId ? { binderId } : {}),
    }));
    const single: SiteMutation[] = items.filter(addsOneByOne).map((i) => ({
      site: 'moxfield',
      op: 'addCard',
      cardId: i.cardId,
      quantity: i.qty,
      finish: i.finish,
      languageId: languageId(langOf(i)),
      ...(binderId ? { binderId } : {}),
    }));
    return [...csv, ...single];
  },
};
