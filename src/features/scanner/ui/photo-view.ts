/**
 * The photo viewer's zoom and pan, like a map: the photo in a frame, "fit" filling the frame with the photo (zoom 1,
 * also when a photo opens), zoomed in around a point (Ctrl and the mouse wheel, the +/− buttons) and moved by
 * dragging. What's drawn is the canvas: the photo and the margin around it (photoArea), seen by zooming out past the
 * fit, never past the canvas's edges.
 */

/** How far in, from the fit (8: a 4,000-pixel photo shown about twice its size on a laptop). */
export const MAX_ZOOM = 8;
/** One +/− click. */
export const ZOOM_STEP = 1.5;

/**
 * The frame (its size on screen) and, at zoom 1 (the photo filling the frame), the canvas's size (`baseW` × `baseH`)
 * and the photo's box in it (`photo`). `minZ`: the zoom at which the whole canvas fits (1 without a margin).
 */
export interface Frame {
  boxW: number;
  boxH: number;
  baseW: number;
  baseH: number;
  minZ: number;
  photo: { x: number; y: number; w: number; h: number };
}

/** Zoom (1 = fit) and where the canvas's top-left corner is in the frame, in screen pixels. */
export interface View {
  z: number;
  x: number;
  y: number;
}

export const FIT: View = { z: 1, x: 0, y: 0 };

/**
 * A frame `boxW` wide for a `width` × `height` photo: as tall as the photo at that width, at most `maxH`; the canvas
 * is `area` (photo pixels, the photo by default).
 */
export function fitFrame(boxW: number, maxH: number, width: number, height: number, area: { x0: number; y0: number; x1: number; y1: number } = { x0: 0, y0: 0, x1: width, y1: height }): Frame {
  if (!boxW || !width || !height) return { boxW, boxH: 0, baseW: 0, baseH: 0, minZ: 1, photo: { x: 0, y: 0, w: 0, h: 0 } };
  const boxH = Math.min(maxH, (boxW * height) / width);
  const s = Math.min(boxW / width, boxH / height);
  const baseW = (area.x1 - area.x0) * s;
  const baseH = (area.y1 - area.y0) * s;
  return { boxW, boxH, baseW, baseH, minZ: Math.min(1, boxW / baseW, boxH / baseH), photo: { x: (0 - area.x0) * s, y: (0 - area.y0) * s, w: width * s, h: height * s } };
}

const between = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The view kept inside the canvas: centred along a side smaller than the frame, else no gap at its edges. */
export function clampView(v: View, f: Frame): View {
  const z = between(v.z, f.minZ, MAX_ZOOM);
  const w = f.baseW * z;
  const h = f.baseH * z;
  return {
    z,
    x: w <= f.boxW ? (f.boxW - w) / 2 : between(v.x, f.boxW - w, 0),
    y: h <= f.boxH ? (f.boxH - h) / 2 : between(v.y, f.boxH - h, 0),
  };
}

/** The fit: the photo filling the frame (centred along its shorter side), its margin beyond the frame's edges. */
export const fitView = (f: Frame): View => clampView({ z: 1, x: (f.boxW - f.photo.w) / 2 - f.photo.x, y: (f.boxH - f.photo.h) / 2 - f.photo.y }, f);

/** The canvas is larger than the frame (it can be moved). */
export const movable = (v: View, f: Frame): boolean => f.baseW * v.z > f.boxW + 0.5 || f.baseH * v.z > f.boxH + 0.5;

/** Zoomed by `factor` around the frame's point (cx, cy): the photo's point there stays there. */
export function zoomAt(v: View, f: Frame, factor: number, cx: number, cy: number): View {
  const cur = clampView(v, f);
  const z = between(cur.z * factor, f.minZ, MAX_ZOOM);
  return clampView({ z, x: cx - ((cx - cur.x) / cur.z) * z, y: cy - ((cy - cur.y) / cur.z) * z }, f);
}

/** Moved by (dx, dy) screen pixels from `from`. */
export const panBy = (from: View, f: Frame, dx: number, dy: number): View => clampView({ ...from, x: from.x + dx, y: from.y + dy }, f);

/** The photo's point (px, py), in photo pixels of a `width`-wide photo: on screen, in the frame. */
export function onScreen(v: View, f: Frame, width: number, px: number, py: number): { x: number; y: number } {
  const s = (f.baseW / width) * v.z;
  return { x: v.x + px * s, y: v.y + py * s };
}

/** The view with the photo's point (px, py) in the frame's middle (as near as the edges allow). */
export function centerOn(v: View, f: Frame, width: number, px: number, py: number): View {
  const s = (f.baseW / width) * v.z;
  return clampView({ ...v, x: f.boxW / 2 - px * s, y: f.boxH / 2 - py * s }, f);
}

/** A box on screen, in the frame's pixels. */
export interface ScreenBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The screen box of photo points (a card's corners), in the frame. */
export function screenBox(v: View, f: Frame, width: number, pts: readonly { x: number; y: number }[]): ScreenBox {
  const at = pts.map((p) => onScreen(v, f, width, p.x, p.y));
  const xs = at.map((p) => p.x);
  const ys = at.map((p) => p.y);
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
}

/**
 * Where a `size` panel goes next to a card (its screen box), inside `area`: to its right when it fits, else to its
 * left, else against the area's side with more room (over the card); its top level with the card's, kept inside the
 * area (at its top when taller than it). `gap` from the card and the area's edges.
 */
export function panelPlace(card: ScreenBox, area: ScreenBox, size: { w: number; h: number }, gap = 8): { x: number; y: number } {
  const minX = area.left + gap;
  const maxX = Math.max(minX, area.right - size.w - gap);
  let x: number;
  if (card.right + gap + size.w <= area.right - gap) x = card.right + gap;
  else if (card.left - gap - size.w >= minX) x = card.left - gap - size.w;
  else x = area.right - card.right >= card.left - area.left ? maxX : minX;
  const minY = area.top + gap;
  return { x: between(x, minX, maxX), y: between(card.top, minY, Math.max(minY, area.bottom - size.h - gap)) };
}

/** Some of the box is in the frame. */
export const inFrame = (b: ScreenBox, f: Pick<Frame, 'boxW' | 'boxH'>): boolean => b.right > 0 && b.bottom > 0 && b.left < f.boxW && b.top < f.boxH;

/** A box in photo pixels (it may reach past the photo's edges). */
export interface Area {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The margin drawn around every photo, and the room past a corner further out, as shares of its longer side. */
export const MARGIN = 0.05;
export const CORNER_PAD = 0.02;

/**
 * What the photo view shows (the user's choice, 2026-12-01): the photo with a margin all around, so a card cut by its
 * edge shows its corners (the detector places them where the card would be) and corners can be moved or placed
 * there, grown to any corner further out (with a little room past it, for its handle).
 */
export function photoArea(width: number, height: number, quads: readonly (readonly { x: number; y: number }[])[], margin = MARGIN, pad = CORNER_PAD): Area {
  const long = Math.max(width, height);
  const m = margin * long;
  const p = pad * long;
  const a: Area = { x0: -m, y0: -m, x1: width + m, y1: height + m };
  for (const q of quads)
    for (const c of q) {
      a.x0 = Math.min(a.x0, c.x - p);
      a.y0 = Math.min(a.y0, c.y - p);
      a.x1 = Math.max(a.x1, c.x + p);
      a.y1 = Math.max(a.y1, c.y + p);
    }
  return a;
}

export const unionArea = (a: Area, b: Area): Area => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });

export const sameArea = (a: Area, b: Area): boolean => a.x0 === b.x0 && a.y0 === b.y0 && a.x1 === b.x1 && a.y1 === b.y1;
