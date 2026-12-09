import { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { cutKey, thumbKey } from '../scan-pictures';
import { sessionPictures, type StoredPhoto } from '../scan-session';

/**
 * The scan's pictures on the page (scan-pictures.ts keys): each one read from storage when first shown, then kept
 * with one address (object URL) while its photo or card is in the scan. A photo read again from storage keeps its
 * address (the photo would reset its zoom otherwise), and only what shows a picture draws again when it comes.
 */
export class Pictures {
  private readonly urls = new Map<string, string>();
  private readonly watchers = new Map<string, Set<() => void>>();
  /** Being read, or read. */
  private readonly asked = new Set<string>();
  private queue: string[] = [];
  private open = true;

  /** A picture's address, or undefined until it's read (`watch` reads it). */
  url = (key: string): string | undefined => this.urls.get(key);

  /** Calls `changed` when the picture's address comes, reading it from storage first if needed; returns the unwatch. */
  watch = (key: string, changed: () => void): (() => void) => {
    let set = this.watchers.get(key);
    if (!set) this.watchers.set(key, (set = new Set()));
    set.add(changed);
    if (!this.urls.has(key) && !this.asked.has(key)) {
      this.asked.add(key);
      // The pictures asked for together (a photo's table rows) are read in one go.
      if (this.queue.push(key) === 1) queueMicrotask(() => void this.read());
    }
    return () => {
      set.delete(changed);
      if (!set.size) this.watchers.delete(key);
    };
  };

  /** A picture the page has just made or been given: its address at once, nothing read. */
  put(key: string, blob: Blob) {
    if (!this.open || this.urls.has(key)) return;
    this.urls.set(key, URL.createObjectURL(blob));
    this.asked.add(key);
    for (const changed of this.watchers.get(key) ?? []) changed();
  }

  /** Frees the addresses of the pictures not in `keys` (a photo removed, a card's former outline). */
  keepOnly(keys: ReadonlySet<string>) {
    for (const [k, u] of this.urls)
      if (!keys.has(k)) {
        URL.revokeObjectURL(u);
        this.urls.delete(k);
        this.asked.delete(k);
      }
  }

  start() {
    this.open = true;
  }

  /** The page goes: every address is freed, and pictures still being read get none. */
  close() {
    this.open = false;
    for (const u of this.urls.values()) URL.revokeObjectURL(u);
    this.urls.clear();
    this.asked.clear();
    this.queue = [];
  }

  private async read() {
    const keys = this.queue;
    this.queue = [];
    const blobs = await sessionPictures(keys).catch((e) => {
      console.error('Scanner: reading the scan’s pictures', e);
      return keys.map(() => undefined);
    });
    keys.forEach((k, i) => {
      const blob = blobs[i];
      // Gone (a photo removed meanwhile), or no longer shown: asked again if it's shown again.
      if (!this.open || !blob || !this.watchers.has(k)) {
        this.asked.delete(k);
        return;
      }
      this.put(k, blob);
    });
  }
}

export const PicturesContext = createContext<Pictures | null>(null);

/** A picture's address (once read), for a key of scan-pictures.ts; undefined meanwhile, or for no key. `own`: the
 * store of a page using it outside its own PicturesContext. */
export function usePicture(key: string | null, own?: Pictures): string | undefined {
  const given = useContext(PicturesContext);
  const pictures = own ?? given;
  const subscribe = useCallback((changed: () => void) => (pictures && key ? pictures.watch(key, changed) : () => {}), [pictures, key]);
  return useSyncExternalStore(subscribe, () => (pictures && key ? pictures.url(key) : undefined));
}

/** Each photo's picture keys (its file, thumbnail and cut-outs): worked out once per stored photo object. */
const keysOf = new WeakMap<StoredPhoto, string[]>();
const photoKeys = (p: StoredPhoto): string[] => {
  let keys = keysOf.get(p);
  if (!keys) keysOf.set(p, (keys = [p.id, thumbKey(p.id), ...p.cards.map((c) => cutKey(p.id, c))]));
  return keys;
};

/** The page's pictures (one store while it's open), their addresses freed as their photos or cards go. */
export function usePictures(photos: readonly StoredPhoto[] | null): Pictures {
  const [pictures] = useState(() => new Pictures());
  useEffect(() => {
    pictures.start();
    return () => pictures.close();
  }, [pictures]);
  useEffect(() => {
    if (photos) pictures.keepOnly(new Set(photos.flatMap(photoKeys)));
  }, [photos, pictures]);
  return pictures;
}
