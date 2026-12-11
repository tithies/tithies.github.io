import { TabTransport, type OpenTabAnswer, type OpenTabWhy } from '@/lib/sites/tab-transport';
import { ALICE, BOB, FakeTabs } from './fake-tabs';

const SITE = { label: 'Moxfield', tabPatterns: ['https://moxfield.com/*'], syncTabUrl: 'https://moxfield.com/decks/personal' };

const opts = { authWaitMs: 50, pollMs: 5 };
const req = { kind: 'deckList' } as const;

/** The user's answers to "open a tab?", in order (and what each question said). */
function asking(...answers: OpenTabAnswer[]) {
  const asked: OpenTabWhy[] = [];
  return { asked, askToOpen: async (why: OpenTabWhy) => (asked.push(why), answers.shift() ?? 'no') };
}

describe('Tab transport', () => {
  it('without account checks, uses any logged-in tab (as before)', async () => {
    const port = new FakeTabs();
    port.tabs = [{ id: 1, account: BOB, active: true }];
    const t = new TabTransport(SITE, opts, port);
    expect(await t.call(req)).toMatchObject({ ok: true });
    expect(port.calls[0].call).toEqual({ req });
  });

  it('uses only tabs logged in as the expected account, and asks the page to check', async () => {
    const port = new FakeTabs();
    port.tabs = [
      { id: 1, account: BOB, active: true },
      { id: 2, account: ALICE },
    ];
    const t = new TabTransport(SITE, { ...opts, expect: ALICE }, port);
    expect(await t.call(req)).toMatchObject({ ok: true, as: ALICE });
    expect(port.calls).toEqual([{ tabId: 2, call: { req, expect: ALICE.userId } }]);
  });

  it('when only another account is logged in, fails naming it and opens no tab', async () => {
    const port = new FakeTabs();
    port.tabs = [{ id: 1, account: BOB, active: true }];
    const t = new TabTransport(SITE, { ...opts, expect: ALICE }, port);
    expect(await t.call(req)).toMatchObject({ ok: false, code: 'wrong_account', as: BOB, message: 'Moxfield is logged in as bob. Log in as alice on Moxfield, then try again.' });
    expect(port.created).toEqual([]);
    expect(port.calls).toEqual([]);
  });

  it('with no tab open, asks first: "Not now" opens nothing', async () => {
    const port = new FakeTabs();
    port.newTabAccount = ALICE;
    const ask = asking('no');
    const t = new TabTransport(SITE, { ...opts, expect: ALICE, askToOpen: ask.askToOpen }, port);
    expect(await t.call(req)).toMatchObject({ ok: false, code: 'no_tab', message: expect.stringContaining('needs a Moxfield tab') });
    expect(ask.asked).toEqual([{ unusable: false, asleep: false }]);
    expect(port.created).toEqual([]);
    expect(port.calls).toEqual([]);
  });

  it('without a way to ask, never opens a tab', async () => {
    const port = new FakeTabs();
    port.newTabAccount = ALICE;
    const t = new TabTransport(SITE, { ...opts, expect: ALICE }, port);
    expect(await t.call(req)).toMatchObject({ ok: false, code: 'no_tab' });
    expect(port.created).toEqual([]);
  });

  it('once the user says so, opens a tab and leaves it open; the next job uses it without asking', async () => {
    const port = new FakeTabs();
    port.newTabAccount = ALICE;
    const ask = asking('open');
    const t = new TabTransport(SITE, { ...opts, expect: ALICE, askToOpen: ask.askToOpen }, port);
    expect(await t.call(req)).toMatchObject({ ok: true, as: ALICE });
    await t.release();
    expect(port.created).toHaveLength(1);
    expect(port.tabs.map((x) => x.id)).toEqual(port.created);
    const next = new TabTransport(SITE, { ...opts, expect: ALICE, askToOpen: ask.askToOpen }, port);
    expect(await next.call(req)).toMatchObject({ ok: true, as: ALICE });
    expect(ask.asked).toHaveLength(1);
    expect(port.created).toHaveLength(1);
  });

  it('says when the open tabs of the site cannot be used', async () => {
    const port = new FakeTabs();
    port.tabs = [{ id: 1, account: null, active: true }];
    const ask = asking('no');
    const t = new TabTransport(SITE, { ...opts, expect: ALICE, askToOpen: ask.askToOpen }, port);
    await t.call(req);
    expect(ask.asked).toEqual([{ unusable: true, asleep: false }]);
  });

  it('a tab asleep is woken instead of opening another one', async () => {
    const port = new FakeTabs();
    port.tabs = [{ id: 1, account: ALICE, asleep: true }];
    const ask = asking('open');
    const t = new TabTransport(SITE, { ...opts, expect: ALICE, askToOpen: ask.askToOpen }, port);
    expect(await t.call(req)).toMatchObject({ ok: true, as: ALICE });
    expect(ask.asked).toEqual([{ unusable: false, asleep: true }]);
    expect(port.created).toEqual([]);
    expect(port.activated).toContain(1);
    expect(port.calls.map((c) => c.tabId)).toEqual([1]);
  });

  it('a tab logged in meanwhile is used instead of opening one', async () => {
    const port = new FakeTabs();
    port.tabs = [{ id: 1, account: null, active: true }];
    const t = new TabTransport(
      SITE,
      {
        ...opts,
        expect: ALICE,
        askToOpen: async () => {
          port.tabs[0].account = ALICE; // the user logged in there while asked
          return 'found';
        },
      },
      port,
    );
    expect(await t.call(req)).toMatchObject({ ok: true, as: ALICE });
    expect(port.created).toEqual([]);
    expect(port.calls.map((c) => c.tabId)).toEqual([1]);
  });

  it("a tab it opened that comes up as another account stays open for logging in", async () => {
    const port = new FakeTabs();
    port.newTabAccount = BOB;
    const t = new TabTransport(SITE, { ...opts, expect: ALICE, askToOpen: async () => 'open' }, port);
    expect(await t.call(req)).toMatchObject({ ok: false, code: 'wrong_account', as: BOB });
    await t.release();
    expect(port.created).toHaveLength(1);
    expect(port.tabs.map((x) => x.id)).toEqual(port.created);
  });

  it('closing the tab it opened mid-job is reported (the job stops)', async () => {
    const port = new FakeTabs();
    port.newTabAccount = ALICE;
    let closed = 0;
    const t = new TabTransport(SITE, { ...opts, expect: ALICE, askToOpen: async () => 'open', onOwnTabClosed: () => closed++ }, port);
    await t.call(req);
    port.close(port.created[0]);
    expect(closed).toBe(1);
  });

  it("'first' binds to the first logged-in account, then sticks to it", async () => {
    const port = new FakeTabs();
    port.tabs = [{ id: 1, account: ALICE, active: true }];
    const t = new TabTransport(SITE, { ...opts, expect: 'first' }, port);
    expect(t.identity).toBeNull();
    expect(await t.call(req)).toMatchObject({ ok: true, as: ALICE });
    expect(t.identity).toEqual(ALICE);
    // The tab logs in as bob: the next request is refused by the page, and no other tab has alice.
    port.tabs[0].account = BOB;
    expect(await t.call(req)).toMatchObject({ ok: false, code: 'wrong_account', as: BOB });
    expect(port.calls.slice(1).every((c) => c.call.expect === ALICE.userId)).toBe(true);
  });

  it('after a mid-job switch, moves to another tab still logged in as the account', async () => {
    const port = new FakeTabs();
    port.tabs = [
      { id: 1, account: ALICE, active: true },
      { id: 2, account: ALICE },
    ];
    const t = new TabTransport(SITE, { ...opts, expect: ALICE }, port);
    await t.call(req);
    port.tabs[0].account = BOB;
    expect(await t.call(req)).toMatchObject({ ok: true, as: ALICE });
    expect(port.calls.map((c) => c.tabId)).toEqual([1, 1, 2]);
  });

  it('never trusts a page that does not say who answered', async () => {
    const port = new FakeTabs();
    port.tabs = [{ id: 1, account: ALICE, old: true }];
    // An old content script reports no identity: not usable, so Tithies opens its own tab.
    port.newTabAccount = null;
    const t = new TabTransport(SITE, { ...opts, expect: ALICE, askToOpen: async () => 'open' }, port);
    expect(await t.call(req)).toMatchObject({ ok: false, code: 'no_tab' });
    expect(port.calls).toEqual([]);
  });

  it('a tab that answers without `as` is refused', async () => {
    const port = new FakeTabs();
    port.tabs = [{ id: 1, account: ALICE }];
    const t = new TabTransport(SITE, { ...opts, expect: ALICE }, port);
    port.call = async () => ({ ok: true, kind: 'deckList', decks: [] }); // no `as`
    expect(await t.call(req)).toMatchObject({ ok: false, code: 'tab_lost', message: expect.stringContaining('older version') });
  });
});
