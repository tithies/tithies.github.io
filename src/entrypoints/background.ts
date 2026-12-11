import { defineBackground, storage } from '#imports';
import { browser } from 'wxt/browser';
import { findRun } from '@/lib/accounts/data';
import { forgetAccount, removeAllData } from '@/lib/accounts/forget';
import { accountKey as keyOf, parseAccountKey, type AccountKey } from '@/lib/accounts/types';
import { migrateStorage } from '@/lib/accounts/migrate';
import { markStaleOps } from '@/lib/changes/log';
import { initialSyncStateOf } from '@/lib/decks/initial-sync';
import { AccountSyncJob } from '@/lib/decks/job';
import { MAX_EXPORT_TARGETS } from '@/lib/export/batch';
import { ExportJob } from '@/lib/export/job';
import { SiteLock } from '@/lib/sites/lock';
import { holdAwake } from '@/lib/keepalive';
import { onMessage, sendMessage } from '@/lib/messaging';
import { isSiteType, SITE_TYPES, siteOf } from '@/lib/sites/registry';
import { SessionRegistry } from '@/lib/sites/sessions';
import { SiteTabAsker } from '@/lib/sites/tab-ask';
import { chromeTabPort, TabTransport, type TabTransportOptions } from '@/lib/sites/tab-transport';
import { parseIdentity } from '@/lib/sites/validate';
import type { SiteType } from '@/lib/sites/types';
import { getSettings } from '@/lib/settings';
import { controlRun, endInterruptedCollectionRuns, Runner, toProgress } from '@/features/f2f-buylist/runner';
import { progressFor, startCollectionRun, startRunFromSite } from '@/features/f2f-buylist/start';
import type { Run } from '@/features/f2f-buylist/types';

const WATCHDOG = 'tithies-watchdog';

/** Whether a dashboard page is open (to ask on). Chrome before 116 can't tell: then assume one is. */
async function dashboardOpen(): Promise<boolean> {
  const runtime = browser.runtime as unknown as { getContexts?: (filter: { contextTypes: string[] }) => Promise<{ documentUrl?: string }[]> };
  if (!runtime.getContexts) return true;
  const pages = await runtime.getContexts({ contextTypes: ['TAB'] }).catch(() => null);
  return pages == null || pages.some((c) => (c.documentUrl ?? '').includes('/dashboard.html'));
}

export default defineBackground(() => {
  void migrateStorage().catch(() => {});
  // An action that was changing a site when the previous worker died is never resumed.
  void markStaleOps().catch(() => {});

  const notify = (run: Run, message?: string) => {
    const tabId = run.source.tabId;
    if (tabId == null) return;
    sendMessage('runProgress', toProgress(run, message), tabId).catch(() => {
      /* tab closed or navigated away: progress is still visible in the dashboard */
    });
  };

  const runner = new Runner({
    onProgress: notify,
    onActiveChange: (active) => holdAwake('f2f-runner', active),
  });

  // One job per site at a time (sync or export): they share the site's tab, pace and the account's data.
  const locks = Object.fromEntries(SITE_TYPES.map((type) => [type, new SiteLock()])) as Record<SiteType, SiteLock>;
  // The pace set in Settings (read at each job start).
  const paceOf = (type: SiteType) => async () => {
    if (type !== 'moxfield') return {};
    const s = await getSettings();
    return { intervalMs: s.moxfieldIntervalMs, jitterMs: s.moxfieldJitterMs, maxIntervalMs: Math.max(siteOf(type).pacing.maxIntervalMs, s.moxfieldIntervalMs) };
  };

  // "Tithies needs a Moxfield tab: open one?", shown by every open dashboard page before a site tab is opened.
  const tabAsker = new SiteTabAsker({ anyPageOpen: dashboardOpen });
  void tabAsker.clear().catch(() => {});
  onMessage('answerSiteTab', ({ data }) => tabAsker.answer(String(data?.id), data?.open === true));
  const siteTransport = (site: ReturnType<typeof siteOf>, ctl: { signal: AbortSignal; onStatus(message: string): void; onOwnTabClosed(): void }, expect: TabTransportOptions['expect']) =>
    new TabTransport(site, { ...ctl, expect, askToOpen: (why) => tabAsker.ask(site, why, ctl.signal) });

  // Decks + collection of each site, read through a logged-in tab of that site (shared by deck features).
  const syncJobs = Object.fromEntries(
    SITE_TYPES.map((type) => {
      const site = siteOf(type);
      const job = new AccountSyncJob(site, {
        createTransport: ({ expect, ...ctl }) => siteTransport(site, ctl, expect),
        clientOptions: paceOf(type),
        onActiveChange: (active) => holdAwake(`${type}-sync`, active),
        lock: locks[type],
      });
      return [type, job];
    }),
  ) as Record<SiteType, AccountSyncJob>;

  // Exports of cards to an account of each site (binder or collection), every write in the change log.
  const exportJobs = Object.fromEntries(
    SITE_TYPES.map((type) => {
      const site = siteOf(type);
      const job = new ExportJob(site, {
        createTransport: ({ expect, ...ctl }) => siteTransport(site, ctl, expect),
        clientOptions: paceOf(type),
        onActiveChange: (active) => holdAwake(`${type}-export`, active),
        lock: locks[type],
      });
      return [type, job];
    }),
  ) as Record<SiteType, ExportJob>;
  for (const job of Object.values(syncJobs)) void job.markStale();
  // A whole-collection check waiting for its read lost it with the previous worker.
  void endInterruptedCollectionRuns().catch(() => {});

  const stopRuns = async (runIds: number[]) => {
    for (const runId of runIds) await controlRun(runId, 'cancel');
    // The runner stops at its next check; wait until it has left these runs (at most 30 s).
    const end = Date.now() + 30_000;
    while (runner.activeRunId != null && runIds.includes(runner.activeRunId) && Date.now() < end) await new Promise((r) => setTimeout(r, 100));
  };
  const allJobs = () => [...Object.values(syncJobs), ...Object.values(exportJobs)];

  onMessage('forgetAccount', async ({ data }) => {
    if (!parseAccountKey(data?.accountKey)) throw new Error('Unknown account.');
    const key = data.accountKey as AccountKey;
    await forgetAccount(key, {
      stopRuns,
      syncJobs: allJobs(),
      removeStorage: async (keys) => {
        for (const k of keys) await storage.removeItem(k as `local:${string}`);
      },
    });
  });

  onMessage('removeAllData', async () => {
    await removeAllData({ stopRuns, jobs: allJobs(), clearStorage: () => browser.storage.local.clear() });
  });

  const openDashboard = (runId?: number, initialSync?: { accountKey: AccountKey; userName: string }) => {
    const route = runId ? `#/f2f/runs/${runId}` : '#/f2f/runs';
    // The dashboard opens the account's initial-sync prompt from these (and drops them from the address).
    const query = initialSync ? `?${new URLSearchParams({ initialSync: initialSync.accountKey, as: initialSync.userName })}` : '';
    return browser.tabs.create({ url: browser.runtime.getURL('/dashboard.html') + route + query });
  };

  onMessage('startRun', async ({ data, sender }) => {
    const settings = await getSettings();
    const res = await startRunFromSite(data, sender.tab?.id, settings.creditBonus);
    runner.kick();
    return res;
  });

  onMessage('startCollectionRun', async ({ data }) => {
    const settings = await getSettings();
    const accountKey = data?.accountKey == null ? null : parseAccountKey(data.accountKey) ? (data.accountKey as AccountKey) : undefined;
    if (accountKey === undefined || !isSiteType(data?.type)) return { ok: false, error: 'Unknown account.' } as const;
    const { result } = await startCollectionRun(data.type, accountKey, {
      sync: syncJobs[data.type],
      creditBonus: settings.creditBonus,
      onQueued: () => runner.kick(),
    });
    return result;
  });

  onMessage('controlRun', async ({ data }) => {
    const before = await findRun(data.runId);
    const ok = await controlRun(data.runId, data.action);
    // A check cancelled while its collection is read: stop the read too, unless it also syncs decks (a deck sync joined it).
    if (ok && data.action === 'cancel' && before?.status === 'fetching_collection') {
      for (const job of Object.values(syncJobs)) {
        const s = job.activeState;
        if (s && s.jobId === before.collectionJobId && s.withDecks === false) job.cancel();
      }
    }
    if (ok && (data.action === 'resume' || data.action === 'retryErrors')) runner.kick();
    const run = await findRun(data.runId);
    if (run) notify(run);
    return { ok, error: ok ? undefined : 'Action not available for this run' };
  });

  onMessage('openDashboard', ({ data }) => {
    const sync = data?.initialSync;
    const ok = sync && parseAccountKey(sync.accountKey) && typeof sync.userName === 'string';
    void openDashboard(data?.runId, ok ? { accountKey: sync.accountKey, userName: sync.userName.slice(0, 80) } : undefined);
  });

  onMessage('accountSetup', ({ data }) => {
    const identity = isSiteType(data?.type) ? parseIdentity(data.account) : null;
    return identity ? initialSyncStateOf(keyOf(data.type, identity.userId)) : null;
  });

  onMessage('startAccountSync', ({ data }) => {
    if (!isSiteType(data.type)) return { ok: false, code: 'no_account', error: 'Unknown site.' } as const;
    return syncJobs[data.type].start({ accountKey: data.accountKey ?? null, collection: data.collection === true, fullCollection: data.fullCollection === true });
  });
  onMessage('cancelAccountSync', ({ data }) => ({ ok: syncJobs[data.type].cancel() }));

  onMessage('readExportTarget', ({ data }) => {
    if (!isSiteType(data?.type) || !parseAccountKey(data.accountKey)) return { ok: false, code: 'no_account', error: 'Unknown account.' } as const;
    const { type, accountKey } = data;
    return exportJobs[type].readTarget(accountKey, data.read ?? { kind: 'binders' }, (p) =>
      void sendMessage('exportReadProgress', { type, accountKey, ...p }).catch(() => {
        /* no dashboard open */
      }),
    );
  });
  onMessage('startExport', ({ data }) => {
    if (!isSiteType(data?.type)) return { ok: false, code: 'unsupported', error: 'Unknown site.' } as const;
    const { type, ...req } = data;
    return exportJobs[type].startMany(req);
  });
  onMessage('cancelExport', ({ data }) => {
    if (!isSiteType(data?.type)) return { ok: false };
    const job = exportJobs[data.type];
    if (data.read === true) return { ok: job.cancelRead() };
    // Only the exports named: a button never cancels another export than its own.
    const ids = data.opIds;
    if (!Array.isArray(ids) || !ids.length || ids.length > MAX_EXPORT_TARGETS || !ids.every((id) => Number.isInteger(id) && id > 0)) return { ok: false };
    return { ok: job.cancel(ids) };
  });

  onMessage('getProgress', ({ data, sender }) => progressFor(data, sender.tab?.id));

  // Which account each open site tab is logged in as (dashboard dot and hints; never adds accounts).
  const sessions = new SessionRegistry();
  const pruneSessions = async () => {
    const open = new Set<number>();
    for (const type of SITE_TYPES) for (const t of await chromeTabPort.query(siteOf(type).tabPatterns).catch(() => [])) open.add(t.id);
    await sessions.prune(open);
  };
  onMessage('siteSessionChanged', ({ data, sender }) => {
    const tabId = sender.tab?.id;
    if (tabId == null || !isSiteType(data?.type)) return;
    const hasAuth = data.hasAuth === true;
    void sessions.report({ tabId, type: data.type, hasAuth, identity: hasAuth ? parseIdentity(data.identity) : null });
    // A logged-in tab showed up: a pending "open one?" needn't be answered.
    if (hasAuth) tabAsker.sessionLive(data.type);
  });
  onMessage('pruneSessions', () => pruneSessions());
  // One sign-out ends the site's session in every tab of this browser profile (they share its
  // cookies), but the other tabs' pages keep their token in memory: tell them to forget it.
  onMessage('siteLoggedOut', async ({ data, sender }) => {
    if (!isSiteType(data?.type) || sender.tab?.id == null) return;
    const from = sender.tab;
    const tabs = await browser.tabs.query({ url: siteOf(data.type).tabPatterns }).catch(() => []);
    for (const t of tabs) {
      if (t.id == null || t.id === from.id || t.incognito !== from.incognito) continue;
      void sendMessage('siteDropSession', undefined, t.id).catch(() => {});
    }
  });
  browser.tabs.onRemoved.addListener((tabId) => void sessions.forget(tabId));
  browser.tabs.onReplaced.addListener((_added, removed) => void sessions.forget(removed));
  void pruneSessions();

  browser.action.onClicked.addListener(() => void openDashboard());

  // Resume runs interrupted by a browser restart or a worker shutdown.
  browser.alarms.create(WATCHDOG, { periodInMinutes: 1 });
  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === WATCHDOG && !runner.isActive) runner.kick();
  });
  browser.runtime.onStartup.addListener(() => runner.kick());
  runner.kick();
});
