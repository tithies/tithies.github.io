/**
 * What the extension asks a collection site (Moxfield, later others) and how the site's page
 * answers. Requests are made by a logged-in tab of the site itself (see each site's hook content
 * script), so session tokens never leave the page; only trimmed, site-neutral data comes back.
 */
import type { CollectionEntry, Finish } from '@/lib/cards/types';
import type { DeckCard, DeckFolder, DeckSummary } from '@/lib/decks/types';

/** Every collection site Tithies supports. */
export type SiteType = 'moxfield';

/** Who a site session belongs to. `userId` is the site's immutable id; `userName` is for display. */
export interface SiteIdentity {
  userId: string;
  userName: string;
}

export type SiteRequest =
  | { kind: 'deckList' }
  /** Every deck folder of the account (folders holding only folders too). */
  | { kind: 'deckFolders'; pageNumber: number }
  | { kind: 'deck'; publicId: string }
  /** A deck's boards as text, as Moxfield's bulk edit shows them (one text per board; every printing on its own line). */
  | { kind: 'deckText'; publicId: string }
  /** `newestFirst`: most recently changed entries first (else by card name). */
  | { kind: 'collection'; pageNumber: number; pageSize: number; newestFirst?: boolean }
  /** One page of one binder's cards (the site's own binder search; `publicId` as in the binder's URL). */
  | { kind: 'binderPage'; publicId: string; pageNumber: number; pageSize: number }
  | { kind: 'binders' }
  /** A write. Every write goes through this one kind, so the change log sees all of them (see SiteClient.mutate). */
  | { kind: 'mutate'; op: SiteMutation };

/** What a CSV import says it did (Moxfield: `{ isSuccessful, totalImportedCount, errors }`). */
export interface ImportAnswer {
  ok: boolean;
  count: number;
  /** The site's row errors, as text. */
  errors: string[];
}

/** A binder of a collection site (Moxfield: a "trade binder", a label on collection entries). */
export interface SiteBinder {
  id: string;
  /** Id used in the binder's URL (may equal `id`). */
  publicId: string;
  name: string;
  visibility: string;
}

export type BinderVisibility = 'private' | 'unlisted' | 'public';

/**
 * Writes Tithies can make on a site. Site-tagged: each site validates its own in the page (the
 * page world isn't trusted) and describes it for the change log (SiteProvider.describeMutation).
 */
export type SiteMutation =
  | { site: 'moxfield'; op: 'createBinder'; name: string; visibility: BinderVisibility }
  /** Removes collection entries (binder cards are collection entries). */
  | { site: 'moxfield'; op: 'bulkRemove'; entryIds: string[] }
  /** Deletes the whole collection. */
  | { site: 'moxfield'; op: 'deleteCollection' }
  /** Moxfield's own CSV import ("moxfield" format), into a binder when `binderId` is given. */
  | { site: 'moxfield'; op: 'importCsv'; csv: string; binderId?: string }
  /**
   * One card by its Moxfield card id (an exact print in one language), Near Mint, as Moxfield's
   * own "add to collection" does; into a binder when `binderId` is given. `languageId`: the
   * Language field (Moxfield's id).
   */
  | { site: 'moxfield'; op: 'addCard'; cardId: string; quantity: number; finish: Finish; languageId: string; binderId?: string }
  /** A deck folder; `name` is its full path ("Parent/Child" makes it in Parent). */
  | { site: 'moxfield'; op: 'createDeckFolder'; name: string }
  /**
   * A new deck (format "none", or `format`: "commander" for a deck with commanders), its mainboard from Moxfield's deck
   * import text, in a folder when `folderId` is given.
   */
  | { site: 'moxfield'; op: 'createDeck'; name: string; visibility: BinderVisibility; folderId?: string; importText: string; format?: string }
  /**
   * Import text added to a deck's mainboard (never Moxfield's `replaceAll`: it empties every board,
   * verified 2026-11-24). `version`: the deck's, as last read.
   */
  | { site: 'moxfield'; op: 'importDeck'; deckId: string; publicId: string; version: number; importText: string }
  /** One card into a deck board by its card id (an exact print in one language): the mainboard, or `board`. */
  | { site: 'moxfield'; op: 'addDeckCard'; deckId: string; publicId: string; version: number; cardId: string; quantity: number; finish: Finish; board?: string }
  /**
   * Every board of a deck at once, as Moxfield's own bulk edit saves them: each board's whole text (what it holds
   * after), every printing kept apart. `pricingProvider`: the one its bulk edit read said (the user's).
   */
  | { site: 'moxfield'; op: 'bulkEditDeck'; publicId: string; version: number; boards: Record<string, string>; pricingProvider?: string };

/** What a deck write says about the deck: its ids, and its version once changed (when the site says). */
export interface DeckAnswer {
  id?: string;
  publicId?: string;
  version?: number;
}

/** A write as it is sent, for the change log (never any auth header). */
export interface DescribedRequest {
  method: string;
  url: string;
  /** Headers of its own (a deck's id and version), never auth. */
  headers?: Record<string, string>;
  /** JSON (pretty), the CSV file, or '' when there is no body. */
  body: string;
}

/** wrong_account: the session belongs to another user than the one asked for (nothing was requested). */
export type SiteErrorCode = 'no_auth' | 'http' | 'network' | 'parse' | 'timeout' | 'no_tab' | 'tab_lost' | 'bad_request' | 'wrong_account';

export interface SiteFailure {
  ok: false;
  /** HTTP status (0 when no response). */
  status: number;
  code: SiteErrorCode;
  message: string;
  /** The session the request was made as (or would have been): null when unknown, absent from older content scripts. */
  as?: SiteIdentity | null;
  /** Writes: the start of the site's answer, for the change log. */
  response?: string;
}

export type SiteSuccess = (
  | { ok: true; kind: 'deckList'; decks: DeckSummary[] }
  | { ok: true; kind: 'deckFolders'; folders: DeckFolder[]; totalPages: number }
  /** `id`, `version`: what a change of the deck must send; `tooBig`: it holds more cards than the site shows. */
  | { ok: true; kind: 'deck'; lastUpdatedAt: string; cards: DeckCard[]; id?: string; version?: number; tooBig?: boolean }
  /** Each board's text (board key → lines), and the prices its bulk edit uses. */
  | { ok: true; kind: 'deckText'; boards: Record<string, string>; pricingProvider?: string }
  /** `totalCopies`: copies in what is searched (every page), when the site says. */
  | { ok: true; kind: 'collection'; entries: CollectionEntry[]; totalResults: number; totalPages: number; pageSize: number; totalCopies?: number }
  | { ok: true; kind: 'binderPage'; entries: CollectionEntry[]; totalResults: number; totalPages: number; pageSize: number; totalCopies?: number }
  | { ok: true; kind: 'binders'; binders: SiteBinder[] }
  /**
   * `response`: the start of the answer (change log); `binder`: what a createBinder made; `imported`:
   * what an import says it did; `folder`, `deck`: the deck folder or deck a deck write made or changed.
   */
  | { ok: true; kind: 'mutate'; status: number; response: string; binder?: SiteBinder; imported?: ImportAnswer; folder?: DeckFolder; deck?: DeckAnswer }
) & {
  /** The session the request was made as (see SiteFailure.as). */
  as?: SiteIdentity | null;
};

/** Results are returned, never thrown: status codes don't survive a thrown error across the messaging layers. */
export type SiteResult = SiteSuccess | SiteFailure;

/** What a site tab can do right now. */
export interface SiteTabStatus {
  /** The page has made an authenticated API request, so Tithies can make its own. */
  hasAuth: boolean;
  /** Who that session belongs to (null when unknown; absent from older content scripts). */
  identity?: SiteIdentity | null;
  authAt?: number;
  path: string;
}

/** One request for a site tab. With `expect` (a userId), the page refuses to send it as anyone else. */
export interface SiteApiCall {
  req: SiteRequest;
  expect?: string;
}

export const sameIdentity = (a: SiteIdentity | null | undefined, b: SiteIdentity | null | undefined): boolean =>
  !!a && !!b && a.userId === b.userId;

export const siteFail = (status: number, code: SiteErrorCode, message: string, as?: SiteIdentity | null): SiteFailure =>
  as === undefined ? { ok: false, status, code, message } : { ok: false, status, code, message, as };
