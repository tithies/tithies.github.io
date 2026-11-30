/**
 * The prints the Scanner shows and names (PrintInfo), and the current account's owned prints: the developer page's
 * "Only my prints" filter over the every-print index (print-index.ts setOwnedOnly).
 */
import type { CollectionEntry } from '@/lib/cards/types';

export interface PrintInfo {
  scryfallId: string;
  name: string;
  set: string;
  setName: string;
  cn: string;
  lang?: string;
  /** How many faces it has (two-faced prints may have a back picture). */
  faces?: number;
  /** The picture is the back face. */
  back?: boolean;
}

/** One entry per print (Scryfall id) of the collection. */
export function ownedPrints(entries: readonly CollectionEntry[]): PrintInfo[] {
  const byId = new Map<string, PrintInfo>();
  for (const e of entries) {
    const c = e.card;
    if (!c.scryfallId || byId.has(c.scryfallId)) continue;
    byId.set(c.scryfallId, { scryfallId: c.scryfallId, name: c.name, set: c.set, setName: c.setName, cn: c.cn, lang: c.lang, faces: c.faces?.length ?? 1 });
  }
  return [...byId.values()];
}
