/**
 * Search hits and the name's lead: cosine similarity over L2-normalized vectors (the search itself: index-file.ts,
 * gpu-search.ts).
 */

export interface Hit {
  /** Row in the index. */
  index: number;
  /** Higher is better: cosine similarity (−1…1). */
  score: number;
}

export function l2normalize(v: Float32Array): Float32Array {
  let s = 0;
  for (let i = 0; i < v.length; i++) s += v[i] * v[i];
  const n = Math.sqrt(s) || 1;
  const out = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) out[i] = v[i] / n;
  return out;
}

/**
 * The best hit's lead over the first hit of another card name: how sure the name is. When every
 * hit has the same name (reprints), its lead over the last hit, a lower bound.
 */
export function nameMargin(hits: readonly Hit[], nameOf: (index: number) => string): number {
  if (hits.length < 2) return 0;
  const top = nameOf(hits[0].index);
  const other = hits.find((h) => nameOf(h.index) !== top) ?? hits[hits.length - 1];
  return hits[0].score - other.score;
}
