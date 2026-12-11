import { moxfieldExporter } from '@/lib/sites/moxfield/export';
import type { BinderVisibility, SiteMutation, SiteType } from '@/lib/sites/types';
import type { PlanLimits } from './plan';
import type { ExportItem } from './types';

/** A deck a deck export changes: its ids and version (what each change of it sends). */
export interface DeckHandle {
  id: string;
  publicId: string;
  version: number;
}

/** The writes of deck exports (into a deck's mainboard, or the board each card is given). */
export interface SiteDeckExporter {
  createFolder(path: string): SiteMutation;
  /**
   * A new deck with `items` (only those the import text can add: plan.ts addedById), in the folder when given; in
   * `format` when given (a deck with commanders: limits.deck.commanderFormat).
   */
  createDeck(name: string, visibility: BinderVisibility, folderId: string | null, items: ExportItem[], format?: string): SiteMutation;
  /** Adds `items` to the deck by import text, each in its board (limits.deck.sections; its cards stay). */
  importIntoDeck(deck: DeckHandle, items: ExportItem[]): SiteMutation;
  /** One item, by its card id, into its board (an item addedById picks: another language, or another board). */
  addToDeck(deck: DeckHandle, item: ExportItem): SiteMutation;
  /**
   * The site's card id for a print (its Scryfall id), or null when the site has none; throws when the site can't be
   * reached. Asked from the dashboard, before the preview, for the cards put in a board only an add by id reaches.
   */
  cardIdOf?(scryfallId: string): Promise<string | null>;
  /**
   * A new deck's every text board at once (the site's bulk edit, limits.deck.freshBoards), with these items each in its
   * board: every line fresh, each printing and finish apart. For a board the import text doesn't reach.
   */
  fill?(deck: DeckHandle, items: ExportItem[]): SiteMutation;
}

/** The writes an export makes on one site. */
export interface SiteExporter {
  limits: PlanLimits;
  createBinder(name: string, visibility: BinderVisibility): SiteMutation;
  /** One write per chunk of entries. */
  removeEntries(entryIds: string[]): SiteMutation[];
  deleteCollection(): SiteMutation;
  /** The writes that add `items`: one per chunk of items, plus one per item `limits.oneByOne` picks; into the binder when given. */
  importItems(items: ExportItem[], binderId: string | null): SiteMutation[];
  /** Deck exports, when the site has decks Tithies can write. */
  decks?: SiteDeckExporter;
  /** A file of `items` for the site's own collection import, to import by hand (the export's "CSV file"). */
  csvFile?(items: readonly ExportItem[]): string;
}

export const EXPORTERS: Partial<Record<SiteType, SiteExporter>> = { moxfield: moxfieldExporter };

export const exporterOf = (type: SiteType): SiteExporter | null => EXPORTERS[type] ?? null;
