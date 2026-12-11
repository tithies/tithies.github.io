/**
 * "Tithies needs a Moxfield tab: open one?" Asked by the background before it opens a site tab
 * (see TabTransport's `askToOpen`). The question is kept in chrome.storage.session, so every open
 * Tithies page shows it (one opened meanwhile too) and the first answer counts. Jobs needing the
 * same site meanwhile wait for the same answer. It answers by itself when a logged-in tab of the
 * site shows up meanwhile ('found'), and with 'no' when no Tithies page is open to ask on, when
 * nobody answers in time, or when every job waiting for it was cancelled.
 */
import { storage } from '#imports';
import { CancelledError } from './client';
import type { OpenTabAnswer, OpenTabWhy } from './tab-transport';
import type { SiteType } from './types';

export interface SiteTabAsk {
  id: string;
  type: SiteType;
  /** The site's name ("Moxfield"). */
  label: string;
  /** Tabs of the site are open, but none can be used. */
  unusable: boolean;
  /** A tab of the site is asleep (Chrome's memory saving): it is woken instead of opening one. */
  asleep: boolean;
  at: number;
}

export const siteTabAsksItem = storage.defineItem<SiteTabAsk[]>('session:siteTabAsks', { fallback: [] });

type AskStore = Pick<typeof siteTabAsksItem, 'getValue' | 'setValue'>;

interface Pending {
  ask: SiteTabAsk;
  done: Promise<OpenTabAnswer>;
  finish(a: OpenTabAnswer): void;
  waiters: number;
}

/** How long a question waits for an answer. */
const ASK_TIMEOUT_MS = 10 * 60_000;

export class SiteTabAsker {
  private pending = new Map<SiteType, Pending>();
  private chain: Promise<void> = Promise.resolve();
  private seq = 0;

  constructor(
    private deps: {
      /** Whether a Tithies page is open to show the question. */
      anyPageOpen: () => Promise<boolean>;
      item?: AskStore;
      timeoutMs?: number;
      now?: () => number;
    },
  ) {}

  private get item(): AskStore {
    return this.deps.item ?? siteTabAsksItem;
  }

  /** Serialises every write, so concurrent changes never overwrite each other. */
  private write(fn: (list: SiteTabAsk[]) => SiteTabAsk[]): Promise<void> {
    const next = this.chain.then(async () => this.item.setValue(fn((await this.item.getValue()) ?? [])));
    this.chain = next.catch(() => {});
    return next;
  }

  /** Forgets questions left by a worker that stopped (nothing waits for them any more). */
  clear(): Promise<void> {
    return this.write(() => []);
  }

  /** Asks (or joins the question already asked for the site) and waits for the answer. Throws CancelledError when `signal` aborts. */
  async ask(site: { type: SiteType; label: string }, why: OpenTabWhy, signal?: AbortSignal): Promise<OpenTabAnswer> {
    if (signal?.aborted) throw new CancelledError();
    let p = this.pending.get(site.type);
    if (!p) {
      if (!(await this.deps.anyPageOpen().catch(() => true))) return 'no';
      p = this.pending.get(site.type) ?? this.start(site, why);
    }
    const asked = p;
    asked.waiters++;
    try {
      return await new Promise<OpenTabAnswer>((resolve, reject) => {
        const onAbort = () => reject(new CancelledError());
        signal?.addEventListener('abort', onAbort, { once: true });
        void asked.done.then((a) => {
          signal?.removeEventListener('abort', onAbort);
          resolve(a);
        });
      });
    } finally {
      asked.waiters--;
      // Nobody waits for it any more (every job was cancelled): take the question away.
      if (asked.waiters === 0 && this.pending.get(site.type) === asked) asked.finish('no');
    }
  }

  /** A page's answer. Returns whether the question was still open. */
  answer(id: string, open: boolean): boolean {
    const p = [...this.pending.values()].find((x) => x.ask.id === id);
    p?.finish(open ? 'open' : 'no');
    return !!p;
  }

  /** A tab of the site is logged in now: the question needn't be answered. */
  sessionLive(type: SiteType): void {
    this.pending.get(type)?.finish('found');
  }

  private start(site: { type: SiteType; label: string }, why: OpenTabWhy): Pending {
    const ask: SiteTabAsk = { id: `${site.type}-${(this.deps.now ?? Date.now)()}-${++this.seq}`, type: site.type, label: site.label, unusable: why.unusable, asleep: why.asleep, at: (this.deps.now ?? Date.now)() };
    let finish!: (a: OpenTabAnswer) => void;
    const done = new Promise<OpenTabAnswer>((resolve) => (finish = resolve));
    const timer = setTimeout(() => p.finish('no'), this.deps.timeoutMs ?? ASK_TIMEOUT_MS);
    const p: Pending = {
      ask,
      done,
      waiters: 0,
      finish: (a) => {
        if (this.pending.get(site.type) !== p) return;
        this.pending.delete(site.type);
        clearTimeout(timer);
        void this.write((list) => list.filter((x) => x.id !== ask.id)).catch(() => {});
        finish(a);
      },
    };
    this.pending.set(site.type, p);
    void this.write((list) => [...list.filter((x) => x.type !== site.type), ask]).catch(() => {});
    return p;
  }
}
