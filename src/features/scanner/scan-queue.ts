/**
 * The order of the Scanner page's work, one engine job at a time: every photo is found and named first (well under
 * a second per card, so its rows show at once), then the cards are checked (print and language), the photos in the
 * order they were added, in one job: a photo's last visual checks run while the next photo's cards are read
 * (pipeline.ts checkPhotos). A check job stops between two cards when a new photo waits to be named.
 */
import { keptAsIs, missedPictures, type StoredCard, type StoredPhoto } from './scan-session';

export type ScanJob = { kind: 'name'; photoId: string } | { kind: 'refind'; photoId: string } | { kind: 'check'; photos: { photoId: string; cards: number[] }[] };

/**
 * A photo whose cards were found with another detector than `detector` (the installed one; none recorded before
 * 2026-12-07), and with a card the user hasn't made theirs: its cards are found again once (the user's choice,
 * 2026-12-07: automatic), each such card taking the new outline when it names the same card at least as well.
 */
export const needsRefind = (p: StoredPhoto, detector: string | undefined): boolean =>
  !!detector && p.status === 'named' && p.detector !== detector && p.cards.some((c) => !keptAsIs(c));

/** A check made with the marks model at hand reads the marks (scanner-check.ts writes it as `check.v`). 3: the marks'
 * corner read right (engine/marks.ts, 2026-12-02): cards read with version 2 are read again once. 4: the year read on
 * the bottom line, with the prints' years at hand (2026-12-04); a check without them is a 3. */
/** A check's version (`check.v`): with the prints' years, 3 + the marks model's version (marks v1 4, v2 5, v3 6…), so
 * each new marks model reads the cards again once; 3 without the years. */
export const CHECK_NO_YEARS = 3;
export const CHECK_NO_SEEN = 4;
export const CHECK_VERSION = 5;
/** The version a check made now gets: what the open index and the installed marks model (its version, 1 at least) allow. */
export const checkVersion = (years: boolean, marks: number) => (years ? CHECK_NO_YEARS + Math.max(1, marks) : CHECK_NO_YEARS);

let recheck = { marks: false, target: 0 };
/** The marks model is installed (the Scanner page says so as it opens): checks made before it are read again once;
 * and with `years` (the open index has the prints' years), checks made before those too, and before the installed marks
 * model (`marks`, its version). Returns recheckKey(). */
export function setMarksRecheck(on: boolean, years = false, marks = 1): number {
  recheck = { marks: on, target: on ? checkVersion(years, marks) : 0 };
  return recheck.target;
}

/** The tab watching another tab's scan: what that tab reads again (its recheckKey). Returns it. */
export function setRecheckKey(target: number): number {
  recheck = { marks: target > 0, target };
  return target;
}

/** What needsCheck reads again (0: nothing): a card's status cached for one key is redone for another (scan-export.ts
 * cardStatus, scan-progress.ts photoSummary), and the page's parts showing statuses render again when it changes. */
export const recheckKey = (): number => recheck.target;

/** The user corrected the card (cardStatus's 'user'): its check stays as it is. */
const corrected = (c: StoredCard) => !!(c.edit?.print || c.edit?.lang || c.edit?.finish);

/**
 * A card still to check, with the every-print index's top 20 to check among: not checked yet; or one whose prints'
 * pictures couldn't be loaded, marked to be read again (`retry`); or, once the marks model is installed, checked before
 * it (no `v`; the user's choice, 2026-12-01: read again once), unless the user corrected it or it was sent. A check
 * that tried the marks model writes `v` even when the model failed, so it isn't read again.
 */
export const needsCheck = (c: StoredCard): boolean => {
  if (!c.result.more) return false;
  if (!c.check) return true;
  if (c.check.retry && missedPictures(c)) return true;
  return recheck.marks && (c.check.v ?? 0) < recheck.target && !c.sentAt && !corrected(c);
};

/**
 * A card found again with a newer detector takes the new outline when it names the same card, unless its match drops by
 * more than REFIND_DROP (a clear drop means the new outline cuts the card badly). A naming score moves by about 0.01 with
 * any small change of outline, so requiring it to be at least as high kept 327 of 460 older outlines (2026-12-08).
 */
export const REFIND_DROP = 0.05;
export const takesNewOutline = (was: { name: string; score: number } | undefined, now: { name: string; score: number } | undefined): boolean =>
  !!was && !!now && now.name === was.name && now.score >= was.score - REFIND_DROP;

/** The next job: the oldest photo to name, else the oldest found with an older detector (`detector`: the installed
 * one's SHA-256), else (checks on) every photo with cards to check, oldest first, else nothing. */
export function nextJob(photos: readonly StoredPhoto[], opts: { check: boolean; detector?: string }): ScanJob | null {
  const byAge = [...photos].sort((a, b) => a.addedAt - b.addedAt);
  const toName = byAge.find((p) => p.status === 'queued');
  if (toName) return { kind: 'name', photoId: toName.id };
  const toRefind = byAge.find((p) => needsRefind(p, opts.detector));
  if (toRefind) return { kind: 'refind', photoId: toRefind.id };
  if (!opts.check) return null;
  const toCheck = byAge.flatMap((p) => {
    const cards = p.status === 'named' ? p.cards.filter(needsCheck).map((c) => c.n) : [];
    return cards.length ? [{ photoId: p.id, cards }] : [];
  });
  return toCheck.length ? { kind: 'check', photos: toCheck } : null;
}

/**
 * The waits before the cards that missed their pictures are read again by themselves (ScanPage), the scan idle: 30 s,
 * then 2 min, then 10 min; after that, when the connection comes back or the page is opened again. A hidden tab waits
 * to be shown (Chrome slows it, and its picture fetches can fail).
 */
export const PICTURES_RETRY_MS = [30_000, 120_000, 600_000];

/** Whether a running check job should stop: a photo is waiting to be named. */
export const shouldYield = (photos: readonly StoredPhoto[]): boolean => photos.some((p) => p.status === 'queued');
