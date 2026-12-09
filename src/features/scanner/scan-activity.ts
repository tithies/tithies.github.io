/**
 * The Scanner's work for the menu's "Running" list (lib/activity.ts) in every dashboard tab, and for the Scanner page
 * of a tab watching another tab's scan (ScanWatch): the Scanner page writes what it's doing to the scanner DB's meta
 * as it goes, and clears it when there's nothing left. A tab that closed
 * without clearing it no longer holds the Scanner's Web Lock, so the entry only shows while a tab holds it.
 */
import { scannerDb } from './store';

/** The Web Lock of the tab that runs the Scanner (one tab at a time). */
export const SCANNER_LOCK = 'tithies-scanner-page';

export interface ScanActivity {
  /** Finding and naming the cards of photos, finding them again with a newer detector, or reading the cards' prints
   * and languages. */
  phase: 'starting' | 'name' | 'refind' | 'check';
  /** Since the work last started, the whole run (scan-progress.ts, in cards read): done, of total. */
  done: number;
  total: number;
  /** The photo being worked on (from 1) of the run's photos, and in phase check the card being read. */
  photo?: { at: number; of: number };
  card?: { at: number; of: number };
  /** The photos being worked on now (their session ids): the tab watching the scan shows them as such. */
  photoIds?: string[];
  /** What the working tab reads again (scan-queue.ts recheckKey): the tab watching shows the same cards as still to read
   * (it doesn't open the prints file that tells it). */
  recheck?: number;
  at: number;
}

const KEY = 'scanActivity';

export async function setScanActivity(a: ScanActivity | null): Promise<void> {
  if (a) await scannerDb.meta.put({ key: KEY, value: a });
  else await scannerDb.meta.delete(KEY);
}

export async function readScanActivity(): Promise<ScanActivity | null> {
  return ((await scannerDb.meta.get(KEY))?.value as ScanActivity | undefined) ?? null;
}

/** Some tab holds the Scanner's lock (true when the browser has no Web Locks: the entry then trusts the row). */
export async function scannerTabOpen(): Promise<boolean> {
  if (!navigator.locks?.query) return true;
  const { held = [] } = await navigator.locks.query();
  return held.some((l) => l.name === SCANNER_LOCK);
}

/** The entry's text. */
export function scanActivityText(a: ScanActivity): string {
  if (a.phase === 'starting') return 'Getting the Scanner ready…';
  const photo = a.photo ? ` · photo ${a.photo.at} of ${a.photo.of}` : '';
  if (a.phase === 'refind') return `Improving the outlines${photo}`;
  return a.phase === 'name' ? `Finding the cards${photo}` : `Reading prints and languages${photo}${a.card ? ` · card ${a.card.at} of ${a.card.of}` : ''}`;
}
