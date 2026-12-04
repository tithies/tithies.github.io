/**
 * The order of the Scanner page's work, one engine job at a time: every photo is found and named first (well under
 * a second per card, so its rows show at once), then the cards are checked (print and language), the photos in the
 * order they were added, in one job: a photo's last visual checks run while the next photo's cards are read
 * (pipeline.ts checkPhotos). A check job stops between two cards when a new photo waits to be named.
 */
import type { StoredCard, StoredPhoto } from './scan-session';

export type ScanJob = { kind: 'name'; photoId: string } | { kind: 'check'; photos: { photoId: string; cards: number[] }[] };

/** A check made with the marks model at hand reads the marks (scanner-check.ts writes it as `check.v`). 3: the marks'
 * corner read right (engine/marks.ts, 2026-12-02): cards read with version 2 are read again once. 4: the year read on
 * the bottom line, with the prints' years at hand (2026-12-04); a check without them is a 3. */
export const CHECK_VERSION = 4;
export const CHECK_NO_YEARS = 3;

let recheck = { marks: false, years: false };
/** The marks model is installed (the Scanner page says so as it opens): checks made before it are read again once;
 * and with `years` (the open index has the prints' years), checks made before those too. */
export function setMarksRecheck(on: boolean, years = false) {
  recheck = { marks: on, years: on && years };
}

/** The user corrected the card (cardStatus's 'user'): its check stays as it is. */
const corrected = (c: StoredCard) => !!(c.edit?.print || c.edit?.lang || c.edit?.finish);

/**
 * A card still to check, with the every-print index's top 20 to check among: not checked yet; or, once the marks model
 * is installed, checked before it (no `v`; the user's choice, 2026-12-01: read again once), unless the user corrected
 * it or it was sent. A check that tried the marks model writes `v` even when the model failed, so it isn't read again.
 */
export const needsCheck = (c: StoredCard): boolean => {
  if (!c.result.more) return false;
  if (!c.check) return true;
  return recheck.marks && (c.check.v ?? 0) < (recheck.years ? CHECK_VERSION : CHECK_NO_YEARS) && !c.sentAt && !corrected(c);
};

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
