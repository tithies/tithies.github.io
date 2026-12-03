/** Formatting helpers shared by every dashboard feature. */
import type { Finish } from '@/lib/cards/types';

export const dateTime = (t: number) => new Date(t).toLocaleString();

/** "28 November 2026", in English like the rest of the UI. */
export const longDate = (d: string | number | Date) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(d));

// English like the rest of the UI (the browser locale would mix in e.g. French).
const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
/** "5 minutes ago", "yesterday"… */
export function timeAgo(t: number, now = Date.now()): string {
  const s = Math.round((t - now) / 1000);
  const abs = Math.abs(s);
  if (abs < 45) return rtf.format(0, 'second');
  if (abs < 3600) return rtf.format(Math.round(s / 60), 'minute');
  if (abs < 86_400) return rtf.format(Math.round(s / 3600), 'hour');
  return rtf.format(Math.round(s / 86_400), 'day');
}

/** "4 min 20 s", "35 s" */
export function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return s % 60 ? `${m} min ${s % 60} s` : `${m} min`;
}

export const FINISH_LABEL: Record<Finish, string> = { nonFoil: 'Non-foil', foil: 'Foil', etched: 'Etched' };
export const finishLabel = (f: Finish) => FINISH_LABEL[f] ?? f;
/** Foil and etched cards shine wherever they're shown (ui/Foil.tsx): etched is a foil finish too. */
export const isShiny = (f: Finish | null | undefined): f is 'foil' | 'etched' => f === 'foil' || f === 'etched';
/** The finish in a plain string (a tooltip, a title): "✦ Foil", "✦ Etched", "Non-foil". */
export const finishWord = (f: Finish) => (isShiny(f) ? `✦ ${finishLabel(f)}` : finishLabel(f));

/** Lower-case, accents removed: for forgiving text search. */
export const fold = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
