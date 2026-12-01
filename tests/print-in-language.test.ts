import { scryfallPrintIn } from '@/lib/cards/scryfall';
import { moxfieldCardFor } from '@/lib/sites/moxfield/cards';
import { addsOneByOne } from '@/lib/sites/moxfield/export';

const answer = (status: number, body?: unknown) => async () => new Response(body === undefined ? '' : JSON.stringify(body), { status });
const deId = '0bd65683-24fc-41a5-adc9-80a3e5d0f6a6';

describe('a print in another language', () => {
  it('is found on Scryfall by set, number and language', async () => {
    const asked: string[] = [];
    const ok = async (url: string) => (asked.push(url), new Response(JSON.stringify({ id: deId, lang: 'de' })));
    expect(await scryfallPrintIn('m19', '251', 'de', ok)).toEqual({ scryfallId: deId });
    expect(asked).toEqual(['https://api.scryfall.com/cards/m19/251/de']);
    // Not printed in that language.
    expect(await scryfallPrintIn('m3c', '213', 'ru', answer(404, { object: 'error' }))).toBeNull();
    await expect(scryfallPrintIn('m19', '251', 'de', answer(503))).rejects.toThrow('503');
  });

  it('is found on Moxfield by its Scryfall id', async () => {
    expect(await moxfieldCardFor(deId, answer(200, { card: { id: 'LDnBp', scryfall_id: deId, lang: 'de' } }))).toBe('LDnBp');
    expect(await moxfieldCardFor(deId, answer(404))).toBeNull();
    // Another print in the answer is not that one.
    expect(await moxfieldCardFor(deId, answer(200, { card: { id: 'X', scryfall_id: '11111111-1111-1111-1111-111111111111' } }))).toBeNull();
    await expect(moxfieldCardFor(deId, answer(429))).rejects.toThrow('too many');
    expect(await moxfieldCardFor('not-an-id', answer(200, { card: { id: 'X' } }))).toBeNull();
  });

  it('is then added to Moxfield on its own, by its card', () => {
    const item = { key: 'k', cardId: 'LDnBp', scryfallId: deId, name: 'Foul Orchard', set: 'm19', setName: 'Core Set 2019', cn: '251', finish: 'nonFoil' as const, lang: 'de', printLang: 'de', qty: 1 };
    expect(addsOneByOne(item)).toBe(true);
    expect(addsOneByOne({ ...item, cardId: '', printLang: 'en' })).toBe(false);
  });
});
