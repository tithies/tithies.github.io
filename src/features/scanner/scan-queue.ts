/**
 * The order of the Scanner page's work, one engine job at a time: every photo is found and named first (well under
 * a second per card, so its rows show at once), then the cards are checked (print and language), the photos in the
 * order they were added, in one job: a photo's last visual checks run while the next photo's cards are read
 * (pipeline.ts checkPhotos). A check job stops between two cards when a new photo waits to be named.
 */
import type { StoredCard, StoredPhoto } from './scan-session';

export type ScanJob = { kind: 'name'; photoId: string } | { kind: 'check'; photos: { photoId: string; cards: number[] }[] };

/** A card still to check: not removed, not checked yet, and with the every-print index's top 20 to check among. */
export const needsCheck = (c: StoredCard): boolean => !c.edit?.removed && !c.check && !!c.result.more;

/** The next job: the oldest photo to name, else (checks on) every photo with cards to check, oldest first, else nothing. */
export function nextJob(photos: readonly StoredPhoto[], opts: { check: boolean }): ScanJob | null {
  const byAge = [...photos].sort((a, b) => a.addedAt - b.addedAt);
  const toName = byAge.find((p) => p.status === 'queued');
  if (toName) return { kind: 'name', photoId: toName.id };
  if (!opts.check) return null;
  const toCheck = byAge.flatMap((p) => {
    const cards = p.status === 'named' ? p.cards.filter(needsCheck).map((c) => c.n) : [];
    return cards.length ? [{ photoId: p.id, cards }] : [];
  });
  return toCheck.length ? { kind: 'check', photos: toCheck } : null;
}

/** Whether a running check job should stop: a photo is waiting to be named. */
export const shouldYield = (photos: readonly StoredPhoto[]): boolean => photos.some((p) => p.status === 'queued');
