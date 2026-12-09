/**
 * The scan's progress for the user: each photo's state (its colour and icon in the photo list), and the whole scan
 * as one bar in two steps, as the dashboard's other jobs show theirs (lib/ui/JobProgress): finding the cards, photo by
 * photo, then reading their prints and languages, card by card.
 */
import { cardStatus } from './scan-export';
import { needsCheck, recheckKey } from './scan-queue';
import type { StoredPhoto } from './scan-session';

/**
 * A photo's state:
 * - 'waiting': to be scanned; 'finding': its cards being found and named now;
 * - 'toRead': its cards found, their prints and languages still to read; 'reading': being read now;
 * - 'failed': it couldn't be scanned; 'empty': no card found;
 * - 'review': some of its cards need a look (orange or red); 'sure': every card sure or corrected;
 * - 'sent': every card added to the site.
 */
export type PhotoState = 'waiting' | 'finding' | 'toRead' | 'reading' | 'failed' | 'empty' | 'review' | 'sure' | 'sent';

export interface PhotoSummary {
  state: PhotoState;
  /** Its cards. */
  cards: number;
  /** Of those not sent yet: to review (orange or red), and still to read. */
  review: number;
  pending: number;
}

/**
 * Each photo's summary and its cards read, by the options and recheckKey(): the page asks for every photo's on every
 * render. A stored photo never changes in place (a change makes a new object), so they hold for their key. The same
 * summary object comes back, so a photo's thumbnail can skip drawing again.
 */
const summaries = new WeakMap<StoredPhoto, Map<string, PhotoSummary>>();
const checkedOf = new WeakMap<StoredPhoto, { key: number; n: number }>();

/** `checking`: the scan reads its cards; `finding` / `reading`: this photo is being worked on now. */
export function photoSummary(p: StoredPhoto, opts: { checking: boolean; finding?: boolean; reading?: boolean }): PhotoSummary {
  const key = `${+opts.checking}${+!!opts.finding}${+!!opts.reading}:${recheckKey()}`;
  let byKey = summaries.get(p);
  const known = byKey?.get(key);
  if (known) return known;
  const s = summarize(p, opts);
  if (!byKey) summaries.set(p, (byKey = new Map()));
  byKey.set(key, s);
  return s;
}

/** A photo's cards read (a card read again, the marks in 2026-12, has a check already: it counts once read again). */
function cardsChecked(p: StoredPhoto): number {
  const key = recheckKey();
  const known = checkedOf.get(p);
  if (known?.key === key) return known.n;
  const n = p.cards.filter((c) => !!c.check && !needsCheck(c)).length;
  checkedOf.set(p, { key, n });
  return n;
}

function summarize(p: StoredPhoto, opts: { checking: boolean; finding?: boolean; reading?: boolean }): PhotoSummary {
  const { cards } = p;
  const open = cards.filter((c) => !c.sentAt);
  const pending = opts.checking ? open.filter(needsCheck).length : 0;
  const review = open.filter((c) => {
    const s = cardStatus(c, { checking: opts.checking });
    return s === 'review' || s === 'unknown';
  }).length;
  const n = { cards: cards.length, review, pending };
  if (p.status === 'failed') return { state: 'failed', ...n };
  if (p.status === 'queued') return { state: opts.finding ? 'finding' : 'waiting', ...n };
  if (!cards.length) return { state: 'empty', ...n };
  if (pending) return { state: opts.reading ? 'reading' : 'toRead', ...n };
  if (!open.length) return { state: 'sent', ...n };
  return { state: review ? 'review' : 'sure', ...n };
}

/** A photo's finding weighs as much as reading this many cards (about 2.2 s against 0.9 s a card, 2026-11-30). */
export const FIND_WEIGHT = 2.5;
/** The cards a photo not scanned yet is taken to hold: the scan's average so far, else this. */
export const CARDS_GUESS = 6;

/** What was done when the work last started: the progress counts from there. */
export interface RunBase {
  /** Photos scanned (named), cards read, and photos fully read. */
  named: number;
  checked: number;
  read: number;
}

/** The counts the progress is made of, for the whole scan now. */
export function scanCounts(photos: readonly StoredPhoto[], checking: boolean) {
  const named = photos.filter((p) => p.status === 'named');
  const states = named.map((p) => photoSummary(p, { checking }));
  return {
    toName: photos.filter((p) => p.status === 'queued').length,
    named: named.length,
    toCheck: states.reduce((n, s) => n + s.pending, 0),
    checked: photos.reduce((n, p) => n + cardsChecked(p), 0),
    /** Photos with cards still to read, and those fully read (cards found, none left to read). */
    toRead: states.filter((s) => s.pending > 0).length,
    read: states.filter((s) => s.cards > 0 && s.pending === 0).length,
    cards: named.reduce((n, p) => n + p.cards.length, 0),
  };
}

export interface ScanProgress {
  /** 1: finding the cards; 2: reading their prints and languages (`steps` is 1 when the scan doesn't read them). */
  step: 1 | 2;
  steps: 1 | 2;
  /** The photo being worked on (from 1) of the photos of this run, for the step. */
  photo: { at: number; of: number };
  /** Step 2: the card being read (from 1), of the run's cards. */
  card?: { at: number; of: number };
  /** The whole run, in cards read (a photo's finding counts FIND_WEIGHT): done, of total. */
  done: number;
  total: number;
}

/**
 * The run's progress (since `base`), or null when there's nothing to do. `finding`: the photo being found now has
 * named `done` of its `total` cards.
 */
export function scanProgress(photos: readonly StoredPhoto[], base: RunBase, checking: boolean, finding?: { done: number; total: number }): ScanProgress | null {
  const n = scanCounts(photos, checking);
  if (!n.toName && !n.toCheck) return null;
  const doneNamed = Math.max(0, n.named - base.named);
  const doneChecked = Math.max(0, n.checked - base.checked);
  const doneRead = Math.max(0, n.read - base.read);
  const guess = n.named ? n.cards / n.named : CARDS_GUESS;
  const part = finding?.total ? Math.min(1, finding.done / finding.total) : 0;
  const done = (doneNamed + (n.toName ? part : 0)) * FIND_WEIGHT + (checking ? doneChecked : 0);
  const total = (doneNamed + n.toName) * FIND_WEIGHT + (checking ? doneChecked + n.toCheck + n.toName * guess : 0);
  const steps = checking ? 2 : 1;
  if (n.toName) return { step: 1, steps, photo: { at: doneNamed + 1, of: doneNamed + n.toName }, done, total };
  return {
    step: 2,
    steps,
    photo: { at: Math.min(doneRead + 1, doneRead + n.toRead), of: doneRead + n.toRead },
    card: { at: Math.min(doneChecked + 1, doneChecked + n.toCheck), of: doneChecked + n.toCheck },
    done,
    total,
  };
}
