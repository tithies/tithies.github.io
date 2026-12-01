/**
 * Moxfield's card for a print in a language, by its Scryfall id: `GET /v1/cards/{moxfieldOrScryfallId}` (its app's
 * SEARCH_BY_ID; public, no session needed, so the dashboard asks it directly). Moxfield has one card object per print
 * and language, like Scryfall (verified 2026-12-01: Scryfall's German M19 #251 is Moxfield's `LDnBp`, `lang: de`; an
 * unknown id is a 404). Its id is what adds that very print to a collection (`addCard`), where Moxfield's CSV import
 * would take the English print.
 */
import { MOX_API_ORIGIN } from './constants';

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

/** Moxfield's card id, or null when it has none for that Scryfall id. Throws when Moxfield can't be reached. */
export async function moxfieldCardFor(scryfallId: string, fetchFn: FetchFn = (i, init) => fetch(i, init), signal?: AbortSignal): Promise<string | null> {
  if (!/^[0-9a-f-]{36}$/i.test(scryfallId)) return null;
  const res = await fetchFn(`${MOX_API_ORIGIN}/v1/cards/${scryfallId}`, { headers: { Accept: 'application/json' }, signal });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Moxfield answered HTTP ${res.status}${res.status === 429 ? ' (too many requests)' : ''}`);
  const card = ((await res.json()) as { card?: { id?: unknown; scryfall_id?: unknown } })?.card;
  if (typeof card?.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(card.id)) throw new Error('Moxfield sent no card');
  // Only that very print: another one would be added in its place.
  if (typeof card.scryfall_id === 'string' && card.scryfall_id.toLowerCase() !== scryfallId.toLowerCase()) return null;
  return card.id;
}
