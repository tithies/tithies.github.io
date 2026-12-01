import { useCallback, useEffect, useRef } from 'react';
import type { StoredPhoto } from '../scan-session';
import { cutKey } from './ScanCardParts';

/**
 * Addresses (object URLs) for the scan's pictures, one per key: a photo by its id, a cut-out by `cutKey`. Keyed by
 * what they show rather than by Blob: a photo read again from storage comes with new Blobs, and a new address would
 * load the picture again (the photo would reset its zoom, and each address would hold a copy until the page goes).
 * The addresses of pictures no longer in `photos` are freed, and all of them when the page goes.
 */
export function useBlobUrls(photos: readonly StoredPhoto[] | null): (key: string, b: Blob) => string {
  const urls = useRef(new Map<string, string>());
  useEffect(() => {
    const map = urls.current;
    return () => {
      for (const u of map.values()) URL.revokeObjectURL(u);
      map.clear();
    };
  }, []);
  useEffect(() => {
    const keep = new Set((photos ?? []).flatMap((p) => [p.id, ...p.cards.map((c) => cutKey(p.id, c))]));
    for (const [k, u] of urls.current)
      if (!keep.has(k)) {
        URL.revokeObjectURL(u);
        urls.current.delete(k);
      }
  }, [photos]);
  return useCallback((key: string, b: Blob) => {
    let u = urls.current.get(key);
    if (!u) urls.current.set(key, (u = URL.createObjectURL(b)));
    return u;
  }, []);
}
