/**
 * The Scanner's own IndexedDB database ("tithies-scanner"), apart from the main one so its schema
 * can change freely. It holds the labelling mode's drafts (labels.ts), the Scanner page's scan session
 * (scan-session.ts) and some metadata (the installed files, the last update check). Model files live in Cache
 * Storage (model-cache.ts). Settings → Remove all data deletes all of it. The reference vectors the developer page
 * once built from the collection ("Built here") were dropped on 2026-11-30 (version 5); the scan's cards once marked
 * "Not a card" on 2026-12-01 (version 6), a deleted card being gone since. The scan's pictures moved out of its photos'
 * rows into their own table on 2026-12-09 (version 7, scan-pictures.ts).
 */
import Dexie, { type EntityTable } from 'dexie';
import type { PhotoLabels } from './labels';
import { cutKey, type StoredPicture } from './scan-pictures';
import type { StoredCard, StoredPhoto } from './scan-session';
import { clearModelCache } from './model-cache';

export interface ScannerMeta {
  key: string;
  value: unknown;
}

/** A photo's labels as last edited (the labelling mode saves as you go). */
export interface LabelDraft {
  file: string;
  /** The photo file's size, to notice another photo with the same name. */
  size: number;
  labels: PhotoLabels;
  updatedAt: number;
}

export class ScannerDB extends Dexie {
  meta!: EntityTable<ScannerMeta, 'key'>;
  labels!: EntityTable<LabelDraft, 'file'>;
  /** The Scanner page's scan session: one row per photo (scan-session.ts), its pictures apart (scanPictures). */
  scanPhotos!: EntityTable<StoredPhoto, 'id'>;
  /** The session's photo files and cut-outs (scan-pictures.ts), by key; `photo` finds a photo's. */
  scanPictures!: EntityTable<StoredPicture, 'key'>;

  constructor(name = 'tithies-scanner') {
    super(name);
    this.version(1).stores({ refs: 'scryfallId, modelKey' });
    this.version(2).stores({ meta: 'key' });
    this.version(3).stores({ labels: 'file' });
    this.version(4).stores({ scanPhotos: 'id, addedAt' });
    // The reference set built on the developer page ("Built here") and its note of prints without a back picture.
    this.version(5)
      .stores({ refs: null })
      .upgrade((tx) => tx.table('meta').delete('noBack'));
    // A card deleted is gone since 2026-12-01: the cards once marked "Not a card" (edit.removed) go, the others
    // keep their numbers, and the highest one is kept so it isn't given again.
    this.version(6).upgrade((tx) =>
      tx
        .table('scanPhotos')
        .toCollection()
        .modify((p: StoredPhoto) => {
          p.lastN = p.cards.reduce((m, c) => Math.max(m, c.n), p.lastN ?? 0);
          p.cards = p.cards.filter((c) => !(c.edit as { removed?: boolean } | undefined)?.removed);
        }),
    );
    // The pictures out of the photos' rows (a card's change wrote its photo's file again): each photo's file under its
    // id, each card's cut-out under cutKey. Only their handles are read and written here (nothing is decoded).
    this.version(7)
      .stores({ scanPictures: 'key, photo' })
      .upgrade(async (tx) => {
        const pictures: StoredPicture[] = [];
        await tx
          .table('scanPhotos')
          .toCollection()
          .modify((p: StoredPhoto & { blob?: unknown; cards: (StoredCard & { crop?: unknown })[] }) => {
            if (p.blob instanceof Blob) pictures.push({ key: p.id, photo: p.id, blob: p.blob });
            delete p.blob;
            for (const c of p.cards ?? []) {
              if (c.crop instanceof Blob && c.quad) pictures.push({ key: cutKey(p.id, c), photo: p.id, blob: c.crop });
              delete c.crop;
            }
          });
        await tx.table('scanPictures').bulkPut(pictures);
      });
  }
}

export const scannerDb = new ScannerDB();

export const labelDrafts = (): Promise<LabelDraft[]> => scannerDb.labels.toArray();

export async function saveLabelDraft(file: string, size: number, labels: PhotoLabels): Promise<void> {
  await scannerDb.labels.put({ file, size, labels, updatedAt: Date.now() });
}

/** When labels.json was last downloaded (drafts edited after it are "not downloaded"). */
export async function labelsDownloadedAt(): Promise<number> {
  return ((await scannerDb.meta.get('labelsDownloadedAt'))?.value as number | undefined) ?? 0;
}

export async function markLabelsDownloaded(at = Date.now()): Promise<void> {
  await scannerDb.meta.put({ key: 'labelsDownloadedAt', value: at });
}

/** Bytes the label drafts take. */
export async function measureScannerData(): Promise<{ bytes: number }> {
  let bytes = 0;
  await scannerDb.labels.each((d) => {
    bytes += 200 + d.labels.cards.length * 220;
  });
  return { bytes };
}

/** Deletes every label draft, the metadata and the cached model files (the scan session stays: clearScannerSession). */
export async function clearScannerData(): Promise<void> {
  await scannerDb.meta.clear();
  await scannerDb.labels.clear();
  if (typeof caches !== 'undefined') await clearModelCache();
}
