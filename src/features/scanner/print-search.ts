/**
 * The card search of the print pickers: each word typed must start a word of the print's name, set code, set name,
 * collector number, language or face, in any order ("sol ring mkc", "mkc sol", "natures lore 311"). Case, accents
 * and punctuation don't matter. Names that start with the first word come first, then shorter names ("forest" puts
 * Forest before Forest Bear).
 */
import { fold } from '@/lib/format';
import type { PrintInfo } from './reference';

/** The words of a text, folded: no case, accents or apostrophes; other punctuation splits ("CMM-904" → cmm, 904). */
export const searchWords = (s: string): string[] =>
  fold(s)
    .replace(/['’‘`]/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** What the search compares for one print. */
export interface PrintSearch {
  /** Every word, each after a space. */
  text: string;
  /** The name's first word. */
  first: string;
  /** The name's length, in folded words. */
  length: number;
}

export function printSearch(p: PrintInfo): PrintSearch {
  const name = searchWords(p.name);
  const rest = searchWords(`${p.set} ${p.setName} ${p.cn} ${p.lang && p.lang !== 'en' ? p.lang : ''} ${p.back ? 'back' : ''}`);
  return { text: ` ${[...name, ...rest].join(' ')}`, first: name[0] ?? '', length: name.join(' ').length };
}

/** The items whose print matches every word of `query`, best first, at most `limit`; the first ones when nothing is typed. */
export function findPrints<T>(items: readonly T[], of: (t: T) => PrintSearch | undefined, query: string, limit: number): T[] {
  const q = searchWords(query);
  if (!q.length) return items.slice(0, limit);
  const hits: { t: T; s: PrintSearch; i: number }[] = [];
  items.forEach((t, i) => {
    const s = of(t);
    if (s && q.every((w) => s.text.includes(` ${w}`))) hits.push({ t, s, i });
  });
  const late = (s: PrintSearch) => Number(!s.first.startsWith(q[0]));
  hits.sort((a, b) => late(a.s) - late(b.s) || a.s.length - b.s.length || a.i - b.i);
  return hits.slice(0, limit).map((h) => h.t);
}
