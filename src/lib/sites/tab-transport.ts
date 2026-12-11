/**
 * Background-only: sends site requests through a logged-in tab of that site (the page makes the
 * request with its own session, so the token never reaches the extension). Uses an open tab when
 * one is logged in (its page renews an expired token by itself). With none, it asks the user
 * first (`askToOpen`), then opens the site and leaves that tab open, so the next action finds it.
 *
 * Moxfield's app doesn't start in a tab that has never been shown (verified 2026-11-10: a tab
 * opened with `active: false` stays on "Loading Moxfield…" and makes no API request). So Tithies'
 * own tab is opened in the foreground until the site has started, then the previous tab is shown
 * again; once started, the page keeps answering from the background.
 */
import { browser } from 'wxt/browser';
import { sendMessage } from '@/lib/messaging';
import { abortableSleep } from './client';
import type { SiteProvider } from './provider';
import { siteFail, type SiteApiCall, type SiteFailure, type SiteIdentity, type SiteRequest, type SiteResult, type SiteTabStatus } from './types';

/** The tab operations the transport needs (the real one is Chrome's; tests pass a fake). */
export interface TabPort {
  /** Open, non-discarded tabs matching `patterns`, most relevant first is not required. */
  query(patterns: string[]): Promise<{ id: number; active: boolean; lastAccessed?: number }[]>;
  /** Tabs matching `patterns` that Chrome put to sleep (discarded: shown again, they reload). */
  asleep(patterns: string[]): Promise<number[]>;
  /** The tab in front of the last focused window. */
  activeTabId(): Promise<number | undefined>;
  create(url: string): Promise<number | undefined>;
  activate(tabId: number): Promise<void>;
  /** The site page's status, or null when no content script answers there. */
  status(tabId: number): Promise<SiteTabStatus | null>;
  /** One request made by the page. Throws when the tab went away mid-request. */
  call(tabId: number, call: SiteApiCall): Promise<SiteResult | null | undefined>;
  onRemoved(listener: (tabId: number) => void): () => void;
}

export const chromeTabPort: TabPort = {
  async query(patterns) {
    const tabs = await browser.tabs.query({ url: patterns, discarded: false });
    return tabs.filter((t) => t.id != null).map((t) => ({ id: t.id!, active: t.active, lastAccessed: t.lastAccessed }));
  },
  async asleep(patterns) {
    const tabs = await browser.tabs.query({ url: patterns, discarded: true }).catch(() => []);
    return tabs.map((t) => t.id).filter((id): id is number => id != null);
  },
  async activeTabId() {
    const [tab] = await browser.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []);
    return tab?.id;
  },
  async create(url) {
    return (await browser.tabs.create({ url, active: true })).id;
  },
  async activate(tabId) {
    await browser.tabs.update(tabId, { active: true }).catch(() => {});
  },
  async status(tabId) {
    try {
      return await sendMessage('siteStatus', undefined, tabId);
    } catch {
      return null; // no content script there (still loading, discarded, or injected by an older build)
    }
  },
  call: (tabId, call) => sendMessage('siteApi', call, tabId),
  onRemoved(listener) {
    browser.tabs.onRemoved.addListener(listener);
    return () => browser.tabs.onRemoved.removeListener(listener);
  },
};

/**
 * The user's answer to "Tithies needs a site tab: open one?". found: a logged-in tab of the site
 * showed up meanwhile (look again instead of opening one).
 */
export type OpenTabAnswer = 'open' | 'found' | 'no';
export interface OpenTabWhy {
  unusable: boolean;
  asleep: boolean;
}

export interface TabTransportOptions {
  signal?: AbortSignal;
  /** Progress text ("Opening Moxfield…"). */
  onStatus?: (message: string) => void;
  /** The tab Tithies opened was closed by the user. */
  onOwnTabClosed?: () => void;
  /**
   * Asks the user before opening a tab of the site (none open can be used). `unusable`: tabs of
   * the site are open, but none can be used (logged out, or a page from before an update).
   * `asleep`: one is asleep, and is woken instead of opening one. Unset: never opens one.
   */
  askToOpen?: (why: OpenTabWhy) => Promise<OpenTabAnswer>;
  /** How long to wait for a tab to have a session (ms). */
  authWaitMs?: number;
  pollMs?: number;
  /** How many times one job may switch to another tab after losing one. */
  maxReacquire?: number;
  /**
   * Whose session requests may use. An account: only tabs logged in as it, and every request is
   * refused by the page if its session isn't that account's. 'first': the first logged-in account
   * found, then only that one (see `identity`). Unset: any logged-in tab, no account checks.
   */
  expect?: SiteIdentity | 'first';
}

class NoTabError extends Error {}

/** The site is logged in as another account than the one asked for. */
class WrongAccountError extends Error {
  constructor(
    message: string,
    readonly actual: SiteIdentity | null,
  ) {
    super(message);
  }
}

export class TabTransport {
  private tabId: number | null = null;
  /** The tab Tithies opened during this job (it stays open afterwards). */
  private ownTabId: number | null = null;
  private reacquired = 0;
  private readonly authWaitMs: number;
  private readonly pollMs: number;
  private readonly maxReacquire: number;
  private readonly stopListening: () => void;
  private readonly checked: boolean;
  private expected: SiteIdentity | null;

  constructor(
    private site: Pick<SiteProvider, 'label' | 'tabPatterns' | 'syncTabUrl'>,
    private opts: TabTransportOptions = {},
    private port: TabPort = chromeTabPort,
  ) {
    this.authWaitMs = opts.authWaitMs ?? 30_000;
    this.pollMs = opts.pollMs ?? 500;
    this.maxReacquire = opts.maxReacquire ?? 2;
    this.checked = opts.expect !== undefined;
    this.expected = opts.expect && opts.expect !== 'first' ? opts.expect : null;
    this.stopListening = port.onRemoved(this.onRemoved);
  }

  /** The account requests are made as (with `expect`): the expected one, or the first one found. */
  get identity(): SiteIdentity | null {
    return this.expected;
  }

  /**
   * Whether requests may go through this tab. With account checks: only a session whose account
   * is known and is the expected one (binding 'first' to it); other accounts go to `others`.
   */
  private async usable(tabId: number, others: SiteIdentity[]): Promise<boolean> {
    const st = await this.port.status(tabId);
    if (!st?.hasAuth) return false;
    if (!this.checked) return true;
    const id = st.identity ?? null;
    if (!id) return false;
    if (!this.expected) this.expected = id;
    if (id.userId === this.expected.userId) return true;
    if (!others.some((o) => o.userId === id.userId)) others.push(id);
    return false;
  }

  private wrongAccount(actual: SiteIdentity): WrongAccountError {
    const { label } = this.site;
    const want = this.expected ? ` Log in as ${this.expected.userName} on ${label}, then try again.` : '';
    return new WrongAccountError(`${label} is logged in as ${actual.userName}.${want}`, actual);
  }

  private onRemoved = (tabId: number) => {
    if (tabId === this.tabId) this.tabId = null;
    if (tabId === this.ownTabId) {
      this.ownTabId = null;
      this.opts.onOwnTabClosed?.();
    }
  };

  private async waitForAuth(tabId: number): Promise<boolean> {
    const end = Date.now() + this.authWaitMs;
    while (Date.now() < end) {
      if ((await this.port.status(tabId))?.hasAuth) return true;
      if (this.ownTabId !== tabId && this.tabId !== tabId) return false; // closed meanwhile
      await abortableSleep(this.pollMs, this.opts.signal);
    }
    return false;
  }

  /**
   * Shows `tabId` until its session is ready (`start` = create it meanwhile), then
   * switches back to whatever tab was in front before. Returns whether the session is ready.
   */
  private async showUntilReady(tabId: number | null, start: () => Promise<number>): Promise<boolean> {
    const previous = await this.port.activeTabId().catch(() => undefined);
    const id = await start();
    if (tabId != null) await this.port.activate(tabId);
    const ready = await this.waitForAuth(id);
    if (ready && previous != null && previous !== id) await this.port.activate(previous);
    return ready;
  }

  /**
   * Picks the tab requests go through: the one Tithies opened, else a logged-in open tab, else
   * (once the user said so) a new tab, left open afterwards.
   */
  private async acquire(): Promise<number> {
    const { label } = this.site;
    for (let round = 0; ; round++) {
      const others: SiteIdentity[] = [];
      if (this.ownTabId != null && (await this.usable(this.ownTabId, others))) return (this.tabId = this.ownTabId);

      const tabs = await this.port.query(this.site.tabPatterns);
      tabs.sort((a, b) => Number(b.active) - Number(a.active) || (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0));
      for (const t of tabs) {
        if (t.id === this.ownTabId) continue;
        if (await this.usable(t.id, others)) return (this.tabId = t.id);
      }
      // Logged in as someone else: a new tab would be too (one login per browser profile).
      if (others.length) throw this.wrongAccount(others[0]);

      // The tab opened earlier in this job is open but not ready: show it again (no need to ask).
      if (this.ownTabId != null) break;
      const asleep = await this.port.asleep(this.site.tabPatterns).catch(() => []);
      const answer = this.opts.askToOpen ? await this.opts.askToOpen({ unusable: tabs.length > 0, asleep: asleep.length > 0 }) : 'no';
      // A logged-in tab showed up while asking: look again (a few times at most).
      if (answer === 'found' && round < 2) continue;
      if (answer !== 'open') throw new NoTabError(`Tithies needs a ${label} tab where you're logged in: open ${label}, then try again.`);
      // A tab asleep: wake it (shown, it reloads) rather than open another one.
      if (asleep.length) this.ownTabId = asleep[0];
      break;
    }

    const others: SiteIdentity[] = [];
    this.opts.onStatus?.(`Opening ${label} (shown for a moment while it starts)…`);
    // Showing it starts the page (a tab never shown doesn't start; a tab asleep reloads).
    const ready = await this.showUntilReady(this.ownTabId, async () => {
      if (this.ownTabId == null) {
        const id = await this.port.create(this.site.syncTabUrl);
        if (id == null) throw new NoTabError(`Couldn't open a ${label} tab.`);
        this.ownTabId = id;
      }
      this.tabId = this.ownTabId;
      return this.ownTabId;
    });
    if (ready && this.ownTabId != null) {
      if (await this.usable(this.ownTabId, others)) return this.ownTabId;
      if (others.length) throw this.wrongAccount(others[0]);
      throw new NoTabError(`Couldn't tell which ${label} account is logged in. Reload the ${label} tab, then try again.`);
    }
    throw new NoTabError(`${label} has no logged-in session. Log in to ${label} in the tab Tithies opened, then try again.`);
  }

  /**
   * Finds the tab requests will go through, without making one, and says whose session it is
   * (with account checks: the expected account, or the one 'first' bound to). Never throws
   * (except when cancelled).
   */
  async connect(): Promise<{ ok: true; identity: SiteIdentity | null } | SiteFailure> {
    try {
      if (this.tabId == null) await this.acquire();
      return { ok: true, identity: this.checked ? this.expected : null };
    } catch (e) {
      if (this.opts.signal?.aborted) throw e;
      if (e instanceof WrongAccountError) return siteFail(0, 'wrong_account', e.message, e.actual);
      return siteFail(0, 'no_tab', e instanceof Error ? e.message : String(e));
    }
  }

  /**
   * One request. Never throws (except when cancelled): failures come back as `{ ok: false }`.
   *
   * A write (`mutate`) is never sent twice: when the tab is lost while it may have been sent, the
   * answer is `tab_lost` (outcome unknown) instead of trying again in another tab. It is still
   * sent again when the page refused it before sending (wrong account, expired session).
   */
  call = async (req: SiteRequest): Promise<SiteResult> => {
    const { label } = this.site;
    const resend = req.kind !== 'mutate';
    const lostWrite = () => siteFail(0, 'tab_lost', `Lost the ${label} tab while the change was being sent: check on ${label} whether it was made.`);
    for (;;) {
      let tabId: number;
      try {
        tabId = this.tabId ?? (await this.acquire());
      } catch (e) {
        if (this.opts.signal?.aborted) throw e;
        if (e instanceof WrongAccountError) return siteFail(0, 'wrong_account', e.message, e.actual);
        return siteFail(0, 'no_tab', e instanceof Error ? e.message : String(e));
      }
      let res: SiteResult | null | undefined;
      try {
        res = await this.port.call(tabId, this.checked ? { req, expect: this.expected?.userId } : { req });
      } catch {
        // The tab was closed, reloaded or navigated away mid-request.
        this.tabId = null;
        if (!resend) return lostWrite();
        if (this.reacquired++ < this.maxReacquire) continue;
        return siteFail(0, 'tab_lost', `Lost the ${label} tab (closed or reloaded). Try again.`);
      }
      if (res == null) {
        this.tabId = null;
        if (!resend) return lostWrite();
        if (this.reacquired++ < this.maxReacquire) continue;
        return siteFail(0, 'tab_lost', `The ${label} tab stopped answering. Reload it and try again.`);
      }
      if (this.checked) {
        // A content script from before account checks doesn't say who answered: never trust it.
        if (res.as === undefined) {
          this.tabId = null;
          return siteFail(0, 'tab_lost', `The ${label} tab runs an older version of Tithies: reload it, then try again.`);
        }
        // The tab now belongs to another account: look for another tab still logged in as the right one.
        // (A failure made as nobody, e.g. "no session", is handled below like any failure.)
        const otherAccount = res.as ? res.as.userId !== this.expected?.userId : res.ok;
        // A write answered as someone else was made (the page checks the account before sending, so it shouldn't happen): never again.
        if (!resend && res.ok && otherAccount) return siteFail(0, 'wrong_account', `${label} made the change as another account.`, res.as);
        if ((!res.ok && res.code === 'wrong_account') || otherAccount) {
          this.tabId = null;
          if (this.reacquired++ < this.maxReacquire) continue;
          return res.ok ? siteFail(0, 'wrong_account', `${label} answered as another account.`, res.as) : res;
        }
      }
      return res;
    }
  };

  /** Stops listening. A tab Tithies opened stays open: the user agreed to it, and the next action uses it without asking. */
  async release(): Promise<void> {
    this.stopListening();
    this.ownTabId = null;
    this.tabId = null;
  }
}
