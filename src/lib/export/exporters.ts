import { moxfieldExporter } from '@/lib/sites/moxfield/export';
import type { BinderVisibility, SiteMutation, SiteType } from '@/lib/sites/types';
import type { PlanLimits } from './plan';
import type { DeckCard } from '@/lib/decks/types';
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
  /** Adds `items` to the deck's mainboard by import text (its cards stay). */
  importIntoDeck(deck: DeckHandle, items: ExportItem[]): SiteMutation;
  /** One item, by its card id, into its board (an item addedById picks: another language, or another board). */
  addToDeck(deck: DeckHandle, item: ExportItem): SiteMutation;
  /**
   * The site's card id for a print (its Scryfall id), or null when the site has none; throws when the site can't be
   * reached. Asked from the dashboard, before the preview, for the cards put in a board only an add by id reaches.
   */
  cardIdOf?(scryfallId: string): Promise<string | null>;
  /**
   * Every board of a deck at once, when the site has a bulk edit (limits.deck.textBoards: the boards it holds): the
   * deck's texts are read (SiteClient.deckText), the cards added to them, and they're saved in one change.
   */
  bulk?: {
    /** The texts with `items` added, each in its board. */
    textWith(boards: Readonly<Record<string, string>>, items: readonly ExportItem[]): Record<string, string>;
    /** The texts show exactly these cards (as read): only then are they saved back. */
    textMatches(boards: Readonly<Record<string, string>>, cards: readonly DeckCard[]): boolean;
    save(deck: DeckHandle, boards: Record<string, string>, pricingProvider?: string): SiteMutation;
  };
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
}

export const EXPORTERS: Partial<Record<SiteType, SiteExporter>> = { moxfield: moxfieldExporter };

export const exporterOf = (type: SiteType): SiteExporter | null => EXPORTERS[type] ?? null;
