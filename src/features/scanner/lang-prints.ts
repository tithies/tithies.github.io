/**
 * A card's print in its language (scan-session.ts `LangPrint`): Scryfall's print for the pictures, as soon as the
 * card's language is known; Moxfield's card for it when exporting to Moxfield (the export adds that very print).
 */
import PQueue from 'p-queue';
import { scryfallPrintIn } from '@/lib/cards/scryfall';
import { moxfieldCardFor } from '@/lib/sites/moxfield/cards';
import type { LangPrint } from './scan-session';

/** Scryfall asks for 50–100 ms between requests: 2 at a time, at most 8 a second. */
const scryfall = new PQueue({ concurrency: 2, intervalCap: 8, interval: 1000 });

/** The print in that language as Scryfall has it (scryfallId null: not printed in it). Throws when Scryfall can't be reached. */
export async function findLangPrint(want: Pick<LangPrint, 'set' | 'cn' | 'lang'>, fetchFn?: typeof fetch): Promise<LangPrint> {
  const found = (await scryfall.add(() => scryfallPrintIn(want.set, want.cn, want.lang, fetchFn))) as Awaited<ReturnType<typeof scryfallPrintIn>>;
  return { set: want.set, cn: want.cn, lang: want.lang, scryfallId: found?.scryfallId ?? null };
}

/** Between two Moxfield lookups (its limits aren't known: one at a time, spaced). */
const MOXFIELD_GAP_MS = 150;

/**
 * Moxfield's cards for these Scryfall ids, one after another, each given to `onFound` (null: Moxfield has none). Throws
 * at the first one Moxfield doesn't answer (those found so far are kept).
 */
export async function findMoxfieldCards<T extends { scryfallId: string }>(todo: readonly T[], onFound: (t: T, moxfieldId: string | null) => Promise<void>, fetchFn?: typeof fetch): Promise<void> {
  for (const [i, t] of todo.entries()) {
    if (i) await new Promise((r) => setTimeout(r, MOXFIELD_GAP_MS));
    await onFound(t, await moxfieldCardFor(t.scryfallId, fetchFn));
  }
}
