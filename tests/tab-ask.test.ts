import { CancelledError } from '@/lib/sites/client';
import { SiteTabAsker, type SiteTabAsk } from '@/lib/sites/tab-ask';

const MOX = { type: 'moxfield', label: 'Moxfield' } as const;

function setup(opts: { pageOpen?: boolean; timeoutMs?: number } = {}) {
  let list: SiteTabAsk[] = [];
  const item = { getValue: async () => list, setValue: async (v: SiteTabAsk[]) => void (list = v) };
  const asker = new SiteTabAsker({ anyPageOpen: async () => opts.pageOpen ?? true, item, timeoutMs: opts.timeoutMs });
  /** The questions shown, once the writes are done. */
  const shown = async () => {
    await new Promise((r) => setTimeout(r, 0));
    return list;
  };
  return { asker, shown };
}

describe('Asking before opening a site tab', () => {
  it('jobs needing the site at the same time share one question; the first answer counts', async () => {
    const { asker, shown } = setup();
    const a = asker.ask(MOX, { unusable: false, asleep: false });
    const b = asker.ask(MOX, { unusable: true, asleep: false });
    const asks = await shown();
    expect(asks).toMatchObject([{ type: 'moxfield', label: 'Moxfield', unusable: false }]);
    expect(asker.answer(asks[0].id, true)).toBe(true);
    expect(await Promise.all([a, b])).toEqual(['open', 'open']);
    expect(await shown()).toEqual([]);
    // Answered already (another page): nothing left to answer.
    expect(asker.answer(asks[0].id, false)).toBe(false);
  });

  it('"Not now" answers no', async () => {
    const { asker, shown } = setup();
    const a = asker.ask(MOX, { unusable: false, asleep: false });
    asker.answer((await shown())[0].id, false);
    expect(await a).toBe('no');
  });

  it('with no Tithies page open to ask on, answers no at once', async () => {
    const { asker, shown } = setup({ pageOpen: false });
    expect(await asker.ask(MOX, { unusable: false, asleep: false })).toBe('no');
    expect(await shown()).toEqual([]);
  });

  it('a logged-in tab showing up meanwhile answers it', async () => {
    const { asker, shown } = setup();
    const a = asker.ask(MOX, { unusable: false, asleep: false });
    await shown();
    asker.sessionLive('moxfield');
    expect(await a).toBe('found');
    expect(await shown()).toEqual([]);
  });

  it('a cancelled job stops waiting; once nobody waits, the question goes away', async () => {
    const { asker, shown } = setup();
    const one = new AbortController();
    const two = new AbortController();
    const a = asker.ask(MOX, { unusable: false, asleep: false }, one.signal);
    const b = asker.ask(MOX, { unusable: false, asleep: false }, two.signal);
    await shown();
    one.abort();
    await expect(a).rejects.toBeInstanceOf(CancelledError);
    expect(await shown()).toHaveLength(1);
    two.abort();
    await expect(b).rejects.toBeInstanceOf(CancelledError);
    expect(await shown()).toEqual([]);
  });

  it('nobody answering in time is a no', async () => {
    const { asker, shown } = setup({ timeoutMs: 10 });
    expect(await asker.ask(MOX, { unusable: false, asleep: false })).toBe('no');
    expect(await shown()).toEqual([]);
  });
});
