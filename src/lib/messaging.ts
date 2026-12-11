import { defineExtensionMessaging } from '@webext-core/messaging';
import type { CollectionEntry } from '@/lib/cards/types';
import type { AccountKey } from '@/lib/accounts/types';
import type { InitialSyncState } from '@/lib/decks/initial-sync';
import type { StartSyncResult } from '@/lib/decks/job';
import type { ReadTargetResult, StartExportsRequest, StartExportsResult } from '@/lib/export/job';
import type { ReadProgress, TargetRead } from '@/lib/export/types';
import type { SiteApiCall, SiteIdentity, SiteResult, SiteTabStatus, SiteType } from '@/lib/sites/types';
import type { RunProgress, RunSource } from '@/features/f2f-buylist/types';
import type { StartCollectionRunResult } from '@/features/f2f-buylist/start';

export type RunAction = 'pause' | 'resume' | 'cancel' | 'retryErrors';

/** Messages between content scripts, extension pages and the background worker. */
interface ProtocolMap {
  /**
   * site tab → background: a Selling run of `account`'s collection (the account of the request that read it).
   * `needsInitialSync`: the account's decks and collection were never read (and the user didn't say "Not now").
   */
  startRun(data: { type: SiteType; account: SiteIdentity; source: Omit<RunSource, 'tabId'>; entries: CollectionEntry[] }): {
    runId: number;
    prints: number;
    accountKey: AccountKey;
    needsInitialSync: boolean;
  };
  /**
   * dashboard → background: a Selling run of `accountKey`'s whole collection (null: whoever is
   * logged in on the site). Answers once the collection read has started; the run waits for it.
   */
  startCollectionRun(data: { type: SiteType; accountKey: AccountKey | null }): StartCollectionRunResult;
  controlRun(data: { runId: number; action: RunAction }): { ok: boolean; error?: string };
  /** Opens the dashboard: on a run, or on the initial-sync prompt of an account (`userName` names it when it isn't in Tithies yet). */
  openDashboard(data: { runId?: number; initialSync?: { accountKey: AccountKey; userName: string } }): void;
  /** site tab → background: whether the panel's account still needs its initial sync (asking never adds it). */
  accountSetup(data: { type: SiteType; account: SiteIdentity }): InitialSyncState | null;
  /** The run, or else the newest run of `accountKey` started from the asking tab. */
  getProgress(data: { runId?: number; accountKey?: AccountKey }): RunProgress | null;
  /** background → site tab */
  runProgress(data: RunProgress): void;

  /**
   * Starts (or joins) the background sync of an account: deck list + changed decks, then the whole
   * collection when `collection` is true. `accountKey: null` syncs (and adds) whoever is logged in.
   * Answers once a tab is found; progress is in the account's meta 'sync'.
   */
  startAccountSync(data: { type: SiteType; accountKey: AccountKey | null; collection: boolean; fullCollection?: boolean }): StartSyncResult;
  cancelAccountSync(data: { type: SiteType }): { ok: boolean };
  /** background → site tab: can this tab make requests to its site? */
  siteStatus(): SiteTabStatus;
  /** background → site tab: one request, made by the page itself (only as `expect`, when given). */
  siteApi(data: SiteApiCall): SiteResult;
  /** site tab → background: the tab's session appeared, went away, or changed account. */
  siteSessionChanged(data: { type: SiteType; hasAuth: boolean; identity: SiteIdentity | null }): void;
  /** site tab → background: the user signed out in this tab (so every tab of the site is logged out). */
  siteLoggedOut(data: { type: SiteType }): void;
  /** background → site tab: another tab signed out, forget this tab's session too. */
  siteDropSession(): boolean;
  /** dashboard → background: drop sessions of tabs that are gone or left the site. */
  pruneSessions(): void;
  /** dashboard → background: the answer to "Tithies needs a site tab: open one?" (see tab-ask.ts). Returns whether it was still asked. */
  answerSiteTab(data: { id: string; open: boolean }): boolean;
  /** dashboard → background: stop everything working for the account, then delete all of its data. */
  forgetAccount(data: { accountKey: AccountKey }): void;
  /** dashboard → background: stop every job, then delete every account, all data and every setting (a fresh install). */
  removeAllData(): void;

  /** dashboard → background: reads what an export preview needs from an account (changes nothing). */
  readExportTarget(data: { type: SiteType; accountKey: AccountKey; read?: TargetRead }): ReadTargetResult;
  /** background → extension pages: pages read so far by readExportTarget. */
  exportReadProgress(data: { type: SiteType; accountKey: AccountKey } & ReadProgress): void;
  /**
   * dashboard → background: starts the exports of the cards to each target, one after another;
   * progress and result are in their change-log rows (`opIds`, in the order they run).
   */
  startExport(data: { type: SiteType } & StartExportsRequest): StartExportsResult;
  /**
   * dashboard → background: stops exports of a site: those of `opIds` (running or waiting), or
   * with `read` only the preview read.
   */
  cancelExport(data: { type: SiteType; opIds?: number[]; read?: boolean }): { ok: boolean };
}

export const { sendMessage, onMessage } = defineExtensionMessaging<ProtocolMap>();
