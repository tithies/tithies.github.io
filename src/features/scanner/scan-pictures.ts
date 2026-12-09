/**
 * The scan session's pictures, kept apart from its photos' and cards' data (store.ts scanPictures, since 2026-12-09:
 * version 7): the photo files and the cards' cut-outs. A card's change then writes only its data: with the pictures in
 * the photo's row, every change wrote the photo's file again (3.5 MB a checked card, 15–33 ms each).
 */
import type { Quad } from './geometry';

/** A picture of the scan: a photo's file (key: the photo's id), its thumbnail (thumbKey), or a card's cut-out (cutKey). */
export interface StoredPicture {
  key: string;
  /** The photo it belongs to: it goes with it. */
  photo: string;
  blob: Blob;
}

/**
 * The key of a card's cut-out: the cut-out changes only with the card's corners, so a card read again from storage
 * keeps its picture (and the page its address).
 */
export const cutKey = (photoId: string, c: { n: number; quad: Quad }) => `${photoId}:${c.n}:${c.quad.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).join(';')}`;

/** The key of a photo's small thumbnail (the photo strip's). */
export const thumbKey = (photoId: string) => `${photoId}:thumb`;
