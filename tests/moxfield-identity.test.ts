import { identityFromAuthorization, identityFromToken, MOX_USER_ID_CLAIM, REFRESH_URL, tokenFromRefresh, tokenFromStartup } from '@/lib/sites/moxfield/identity';
import { MoxPageSession, type SessionInfo } from '@/lib/sites/moxfield/page-api';
import { bearer, fakeJwt, fixture } from './helpers';

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');

const ALICE = { userId: '111111', userName: 'alice' };
const BOB = { userId: '222222', userName: 'bob' };

describe('Moxfield identity', () => {
  it('reads the account from the token claims', () => {
    expect(identityFromToken(fakeJwt('111111', 'alice'))).toEqual({ ...ALICE, expiresAt: 2_000_000_000_000 });
    expect(identityFromAuthorization(bearer('111111', 'alice'))).toMatchObject(ALICE);
    // Numeric claims and non-ASCII usernames.
    expect(identityFromToken(fakeJwt(333 as unknown as string, 'zoé'))).toMatchObject({ userId: '333', userName: 'zoé' });
  });

  it('gives null for anything it cannot read', () => {
    expect(identityFromAuthorization(undefined)).toBeNull();
    expect(identityFromAuthorization('Basic abc')).toBeNull();
    expect(identityFromAuthorization('Bearer not-a-jwt')).toBeNull();
    expect(identityFromToken(`${b64({})}.${b64({ sub: 'alice' })}.x`)).toBeNull(); // no user id claim
    expect(identityFromToken(`${b64({})}.${b64({ [MOX_USER_ID_CLAIM]: '1' })}.x`)).toBeNull(); // no username
    expect(identityFromToken('a.%%%.c')).toBeNull();
  });

  it('finds the fresh token in a startup answer', () => {
    const body = fixture<any>('moxfield-startup.json');
    expect(identityFromToken(tokenFromStartup(body))).toMatchObject(ALICE);
    expect(tokenFromStartup({ refresh: { access_token: 'nope' } })).toBeNull();
    expect(tokenFromStartup(null)).toBeNull();
  });
});

describe('Moxfield page session', () => {
  const okDeckList = () => new Response(JSON.stringify({ decks: [] }), { status: 200 });

  function setup() {
    const changes: SessionInfo[] = [];
    const session = new MoxPageSession((s) => changes.push(s), () => 1000);
    return { session, changes };
  }

  it('follows the newest token, and its account with it', () => {
    const { session, changes } = setup();
    expect(session.status('/')).toMatchObject({ hasAuth: false, identity: null });
    session.noteRequest({ authorization: bearer('111111', 'alice'), 'x-moxfield-version': '1', accept: 'json' });
    expect(session.status('/')).toMatchObject({ hasAuth: true, identity: ALICE });
    // Same account, refreshed token: no change reported.
    session.noteRequest({ authorization: `Bearer ${fakeJwt('111111', 'alice', { jti: 'second' })}` });
    expect(changes).toEqual([{ hasAuth: true, identity: ALICE }]);
    // Logged in as someone else in this tab.
    session.noteRequest({ authorization: bearer('222222', 'bob') });
    expect(session.info()).toEqual({ hasAuth: true, identity: BOB });
    expect(changes).toHaveLength(2);
    // Requests without a token (logged-out pages, the startup call) don't touch the session.
    session.noteRequest({ accept: 'json' });
    expect(session.info().identity).toEqual(BOB);
  });

  it('takes the token handed out by startup/authenticated, and drops the session when it is refused', () => {
    const { session } = setup();
    session.noteRequest({ authorization: bearer('222222', 'bob'), 'x-moxfield-version': '7' });
    session.noteStartup(200, fixture('moxfield-startup.json'));
    expect(session.info().identity).toEqual(ALICE);
    session.noteStartup(500, null); // server error: leave it
    expect(session.info().hasAuth).toBe(true);
    session.noteStartup(401, null);
    expect(session.info()).toEqual({ hasAuth: false, identity: null });
  });

  it('refuses a request for another account before fetching anything', async () => {
    const { session } = setup();
    session.noteRequest({ authorization: bearer('222222', 'bob') });
    const fetch = vi.fn(async () => okDeckList());
    const res = await session.api({ req: { kind: 'deckList' }, expect: ALICE.userId }, fetch);
    expect(res).toMatchObject({ ok: false, code: 'wrong_account', as: BOB });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('refuses when it cannot tell whose session it is', async () => {
    const { session } = setup();
    session.noteRequest({ authorization: 'Bearer opaque-token' });
    const fetch = vi.fn(async () => okDeckList());
    expect(await session.api({ req: { kind: 'deckList' }, expect: ALICE.userId }, fetch)).toMatchObject({ ok: false, code: 'wrong_account', as: null });
    expect(fetch).not.toHaveBeenCalled();
    // Without account checks it still works (and says it doesn't know who answered).
    expect(await session.api({ req: { kind: 'deckList' } }, fetch)).toMatchObject({ ok: true, as: null });
  });

  it('says who every answer was made as, and forgets a refused token', async () => {
    const { session } = setup();
    expect(await session.api({ req: { kind: 'deckList' } }, async () => okDeckList())).toMatchObject({ ok: false, code: 'no_auth', as: null });
    session.noteRequest({ authorization: bearer('111111', 'alice') });
    const seen: Record<string, string>[] = [];
    const ok = await session.api({ req: { kind: 'deckList' }, expect: ALICE.userId }, async (_url, headers) => {
      seen.push(headers);
      return okDeckList();
    });
    expect(ok).toMatchObject({ ok: true, kind: 'deckList', as: ALICE });
    expect(seen[0].authorization).toBe(bearer('111111', 'alice'));
    const refused = await session.api({ req: { kind: 'deckList' } }, async () => new Response('', { status: 401 }));
    expect(refused).toMatchObject({ ok: false, code: 'no_auth', as: ALICE });
    expect(session.info().hasAuth).toBe(false);
  });

  it('a refused old token does not drop a newer session', async () => {
    const { session } = setup();
    session.noteRequest({ authorization: bearer('111111', 'alice') });
    let release!: () => void;
    const pending = session.api({ req: { kind: 'deckList' } }, () => new Promise<Response>((r) => (release = () => r(new Response('', { status: 401 })))));
    session.noteRequest({ authorization: bearer('222222', 'bob') }); // logged in again meanwhile
    release();
    await pending;
    expect(session.info()).toEqual({ hasAuth: true, identity: BOB });
  });

  it('the panel reads the collection as the account of the captured request', async () => {
    const { session } = setup();
    const page = fixture<{ data: unknown[] }>('moxfield-page.json');
    const url = 'https://api2.moxfield.com/v1/collections/search?q=%20&setId=abc&pageNumber=1&pageSize=50';
    expect(session.noteCollectionSearch(url, { authorization: bearer('111111', 'alice') })).toBe(true);
    expect(session.noteCollectionSearch('https://api2.moxfield.com/v1/trade-binders', {})).toBe(false);
    // The tab switches to another account after the capture.
    session.noteRequest({ authorization: bearer('222222', 'bob') });
    expect(session.captureInfo()).toMatchObject({ hasCapture: true, account: ALICE });
    const tokens: string[] = [];
    const res = await session.readCapture(
      { pageSize: 50, delayMs: 0 },
      async (_u, headers) => {
        tokens.push(headers.authorization);
        return new Response(JSON.stringify({ ...page, pageSize: 50, totalPages: 2, totalResults: 2 * page.data.length }), { status: 200 });
      },
      undefined,
      async () => {},
    );
    expect(res.account).toEqual(ALICE);
    expect(tokens).toEqual([bearer('111111', 'alice'), bearer('111111', 'alice')]);
    expect(res.entries.length).toBeGreaterThan(0);
  });
});

describe('Moxfield sign-out', () => {
  const okDeckList = () => new Response(JSON.stringify({ decks: [] }), { status: 200 });
  const ALICE_ = { userId: '111111', userName: 'alice' };
  const BOB_ = { userId: '222222', userName: 'bob' };
  const search = 'https://api2.moxfield.com/v1/collections/search?q=%20&pageNumber=1&pageSize=50';

  it('recognises the sign-out call', async () => {
    const { isLogoutPath } = await import('@/lib/sites/moxfield/identity');
    expect(isLogoutPath('/v2/account/logout')).toBe(true);
    expect(isLogoutPath('/v1/account/logout/')).toBe(true);
    expect(isLogoutPath('/v2/account/token')).toBe(false);
  });

  it("forgets the session and the panel's capture, and never takes their token back", async () => {
    const changes: SessionInfo[] = [];
    const session = new MoxPageSession((s) => changes.push(s));
    const old = bearer('111111', 'alice');
    session.noteRequest({ authorization: old });
    session.noteCollectionSearch(search, { authorization: old });
    expect(session.logout()).toEqual(ALICE_);
    expect(session.info()).toEqual({ hasAuth: false, identity: null });
    expect(session.captureInfo()).toEqual({ hasCapture: false });
    expect(changes.at(-1)).toEqual({ hasAuth: false, identity: null });
    // Moxfield still accepts the old token, so Tithies must refuse to use it by itself.
    const fetch = vi.fn(async () => okDeckList());
    expect(await session.api({ req: { kind: 'deckList' } }, fetch)).toMatchObject({ ok: false, code: 'no_auth' });
    expect(fetch).not.toHaveBeenCalled();
    // A late request or search carrying the old token doesn't bring it back…
    session.noteRequest({ authorization: old });
    expect(session.noteCollectionSearch(search, { authorization: old })).toBe(false);
    expect(session.info().hasAuth).toBe(false);
    // …but logging in again (a new token) does.
    session.noteRequest({ authorization: bearer('222222', 'bob') });
    expect(session.info()).toEqual({ hasAuth: true, identity: BOB_ });
  });

  it('stops a collection read when the user signs out meanwhile (not when the filters change)', async () => {
    const page = fixture<{ data: unknown[] }>('moxfield-page.json');
    const answer = () => new Response(JSON.stringify({ ...page, pageSize: 50, totalPages: 3, totalResults: 150 }), { status: 200 });
    const read = async (between: (s: MoxPageSession) => void) => {
      const session = new MoxPageSession();
      session.noteRequest({ authorization: bearer('111111', 'alice') });
      session.noteCollectionSearch(search, { authorization: bearer('111111', 'alice') });
      let pages = 0;
      return session.readCapture({ pageSize: 50, delayMs: 0 }, async () => {
        if (++pages === 2) between(session);
        return answer();
      }, undefined, async () => {});
    };
    await expect(read((s) => s.noteCollectionSearch(`${search}&setId=x`, { authorization: bearer('111111', 'alice') }))).resolves.toMatchObject({ account: ALICE_ });
    await expect(read((s) => s.logout())).rejects.toThrow('You logged out of Moxfield');
  });

  it('a session whose token has expired is not used', async () => {
    let now = 1_000_000_000_000;
    const session = new MoxPageSession(undefined, () => now);
    session.noteRequest({ authorization: `Bearer ${fakeJwt('111111', 'alice', { exp: now / 1000 + 900 })}` });
    expect(session.info().hasAuth).toBe(true);
    now += 900_000 + 30_000; // expired, within the grace period
    expect(session.info().hasAuth).toBe(true);
    now += 60_000;
    expect(session.info()).toEqual({ hasAuth: false, identity: null });
    const fetch = vi.fn(async () => okDeckList());
    expect(await session.api({ req: { kind: 'deckList' } }, fetch)).toMatchObject({ ok: false, code: 'no_auth', message: expect.stringContaining('expired') });
    expect(fetch).not.toHaveBeenCalled();
    // The page refreshed its token: usable again.
    session.noteRequest({ authorization: `Bearer ${fakeJwt('111111', 'alice', { exp: now / 1000 + 900, jti: 'new' })}` });
    expect(session.info().hasAuth).toBe(true);
  });
});

describe('Moxfield page session: renewing the login', () => {
  const okDeckList = () => new Response(JSON.stringify({ decks: [] }), { status: 200 });
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

  /** A session seen two hours ago (its token long expired), with the short id the page sends. */
  function idle() {
    let now = 1_000_000_000_000;
    const session = new MoxPageSession(undefined, () => now);
    session.noteRequest({ authorization: `Bearer ${fakeJwt('111111', 'alice', { exp: now / 1000 + 900 })}`, 'x-session-user': 'abcde', 'x-moxfield-version': '1' });
    now += 2 * 3600_000;
    const fresh = fakeJwt('111111', 'alice', { exp: now / 1000 + 900, jti: 'fresh' });
    return { session, fresh, later: (ms: number) => (now += ms) };
  }

  it('reads a renewal answer', () => {
    const token = fakeJwt('111111', 'alice');
    expect(tokenFromRefresh({ access_token: token, user_id: 'abcde' })).toEqual({ token, sessionUser: 'abcde' });
    expect(tokenFromRefresh({ access_token: token })).toEqual({ token });
    expect(tokenFromRefresh({ access_token: 'nope' })).toBeNull();
    expect(tokenFromRefresh(null)).toBeNull();
  });

  it('an expired token is renewed as the page does, then the request goes with the new one', async () => {
    const { session, fresh } = idle();
    // Still a session: it can be renewed.
    expect(session.info()).toEqual({ hasAuth: true, identity: ALICE });
    const seen: { url: string; headers: Record<string, string>; init?: unknown }[] = [];
    const fetch = vi.fn(async (url: string, headers: Record<string, string>, init?: unknown) => {
      seen.push({ url, headers, init });
      return url === REFRESH_URL ? json({ access_token: fresh, user_id: 'abcde', expires_in_minutes: 15 }) : okDeckList();
    });
    expect(await session.api({ req: { kind: 'deckList' }, expect: ALICE.userId }, fetch)).toMatchObject({ ok: true, as: ALICE });
    // The login cookie and the short id only: no token, no session headers.
    expect(seen[0]).toEqual({ url: REFRESH_URL, headers: {}, init: { method: 'POST', body: JSON.stringify({ userId: 'abcde', isAppLogin: false }), contentType: 'application/json' } });
    expect(seen[1].headers).toEqual({ authorization: `Bearer ${fresh}`, 'x-session-user': 'abcde', 'x-moxfield-version': '1' });
    // Fresh now: the next request needs no renewal.
    await session.api({ req: { kind: 'deckList' } }, fetch);
    expect(seen.filter((x) => x.url === REFRESH_URL)).toHaveLength(1);
  });

  it('a request refused as logged out is sent once more after a renewal (a refused one changed nothing)', async () => {
    const session = new MoxPageSession(undefined, () => 1000);
    session.noteRequest({ authorization: bearer('111111', 'alice'), 'x-session-user': 'abcde' });
    const fresh = fakeJwt('111111', 'alice', { jti: 'fresh' });
    const urls: string[] = [];
    let refusals = 1;
    const fetch = async (url: string, headers: Record<string, string>) => {
      urls.push(url === REFRESH_URL ? 'renew' : headers.authorization === `Bearer ${fresh}` ? 'new' : 'old');
      if (url === REFRESH_URL) return json({ access_token: fresh, user_id: 'abcde' });
      return refusals-- > 0 ? new Response('', { status: 401 }) : okDeckList();
    };
    expect(await session.api({ req: { kind: 'deckList' } }, fetch)).toMatchObject({ ok: true });
    expect(urls).toEqual(['old', 'renew', 'new']);
    expect(session.info().hasAuth).toBe(true);
  });

  it('a refused renewal ends the session', async () => {
    const { session } = idle();
    const fetch = vi.fn(async (url: string) => (url === REFRESH_URL ? json({}, 400) : okDeckList()));
    expect(await session.api({ req: { kind: 'deckList' } }, fetch)).toMatchObject({ ok: false, code: 'no_auth' });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(session.info()).toEqual({ hasAuth: false, identity: null });
  });

  it("a renewal that can't reach Moxfield keeps the session for the next try", async () => {
    const { session } = idle();
    const fetch = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(await session.api({ req: { kind: 'deckList' } }, fetch)).toMatchObject({ ok: false, code: 'no_auth', message: expect.stringContaining("couldn't be renewed") });
    expect(session.info().hasAuth).toBe(true);
  });

  it('requests at the same time share one renewal', async () => {
    const { session, fresh } = idle();
    let renewals = 0;
    const fetch = async (url: string) => {
      if (url !== REFRESH_URL) return okDeckList();
      renewals++;
      await new Promise((r) => setTimeout(r, 5));
      return json({ access_token: fresh });
    };
    const res = await Promise.all([1, 2, 3].map(() => session.api({ req: { kind: 'deckList' } }, fetch)));
    expect(res.every((r) => r.ok)).toBe(true);
    expect(renewals).toBe(1);
  });

  it('a sign-out during a renewal is not undone by it', async () => {
    const { session, fresh } = idle();
    let answer!: () => void;
    const pending = session.api({ req: { kind: 'deckList' } }, (url) =>
      url === REFRESH_URL ? new Promise<Response>((r) => (answer = () => r(json({ access_token: fresh })))) : Promise.resolve(okDeckList()),
    );
    await Promise.resolve();
    session.logout();
    answer();
    expect(await pending).toMatchObject({ ok: false, code: 'no_auth' });
    expect(session.info()).toEqual({ hasAuth: false, identity: null });
  });

  it("follows the page's own renewals, and its refusal", () => {
    const { session } = idle();
    session.noteRefresh(200, { access_token: fakeJwt('222222', 'bob'), user_id: 'bbbbb' });
    expect(session.info()).toEqual({ hasAuth: true, identity: BOB });
    session.noteRefresh(500, null); // server error: leave it
    expect(session.info().hasAuth).toBe(true);
    session.noteRefresh(400, null);
    expect(session.info()).toEqual({ hasAuth: false, identity: null });
  });
});
