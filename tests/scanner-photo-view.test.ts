import { centerOn, clampView, FIT, fitFrame, fitView, inFrame, MAX_ZOOM, movable, onScreen, panBy, panelPlace, photoArea, screenBox, unionArea, zoomAt } from '@/features/scanner/ui/photo-view';

// A 4000 × 3000 photo in a frame 1000 wide, at most 600 tall: the whole photo is 800 × 600, centred.
const f = fitFrame(1000, 600, 4000, 3000);

describe('the photo viewer', () => {
  it('fits the whole photo, centred, in a frame as tall as the photo at most', () => {
    expect(f).toEqual({ boxW: 1000, boxH: 600, baseW: 800, baseH: 600, minZ: 1, photo: { x: 0, y: 0, w: 800, h: 600 } });
    expect(clampView(FIT, f)).toEqual({ z: 1, x: 100, y: 0 });
    // A wide photo: the frame is only as tall as the photo.
    expect(fitFrame(1000, 600, 4000, 1000)).toMatchObject({ boxW: 1000, boxH: 250, baseW: 1000, baseH: 250 });
  });

  it('zooms around the pointer, between the fit and MAX_ZOOM', () => {
    // The photo's point under (500, 300), its middle, stays there.
    const v = zoomAt(FIT, f, 2, 500, 300);
    expect(v).toEqual({ z: 2, x: -300, y: -300 });
    expect(onScreen(v, f, 4000, 2000, 1500)).toEqual({ x: 500, y: 300 });
    // Out past the fit, or in past the most.
    expect(zoomAt(v, f, 0.1, 500, 300)).toEqual({ z: 1, x: 100, y: 0 });
    expect(zoomAt(v, f, 100, 500, 300).z).toBe(MAX_ZOOM);
  });

  it('moves by dragging, never past the photo’s edges', () => {
    const v = zoomAt(FIT, f, 2, 500, 300);
    expect(panBy(v, f, 100, 50)).toEqual({ z: 2, x: -200, y: -250 });
    // 1600 × 1200 shown in 1000 × 600: x from −600 to 0, y from −600 to 0.
    expect(panBy(v, f, 1000, 1000)).toEqual({ z: 2, x: 0, y: 0 });
    expect(panBy(v, f, -1000, -1000)).toEqual({ z: 2, x: -600, y: -600 });
    // At the fit, it doesn't move.
    expect(panBy(clampView(FIT, f), f, 50, 50)).toEqual({ z: 1, x: 100, y: 0 });
  });

  it('brings a point to the middle, as near as the edges allow', () => {
    const v = zoomAt(FIT, f, 4, 500, 300);
    const c = centerOn(v, f, 4000, 3000, 750);
    expect(onScreen(c, f, 4000, 3000, 750)).toEqual({ x: 500, y: 300 });
    // A corner can't come to the middle: the photo stops at its edge.
    expect(centerOn(v, f, 4000, 0, 0)).toEqual({ z: 4, x: 0, y: 0 });
  });

  it('puts a card’s editor beside it, inside the window and the photo’s column', () => {
    const size = { w: 300, h: 320 };
    const area = { left: 0, top: 0, right: 1000, bottom: 600 };
    // A card's corners on screen: the photo at the fit is shown at 0.2, from x = 100.
    const card = screenBox(clampView(FIT, f), f, 4000, [
      { x: 500, y: 400 },
      { x: 1000, y: 400 },
      { x: 1000, y: 1100 },
      { x: 500, y: 1100 },
    ]);
    expect(card).toEqual({ left: 200, top: 80, right: 300, bottom: 220 });
    // Room on its right.
    expect(panelPlace(card, area, size)).toEqual({ x: 308, y: 80 });
    // None on its right: on its left.
    expect(panelPlace({ left: 700, top: 80, right: 800, bottom: 220 }, area, size)).toEqual({ x: 392, y: 80 });
    // Room on neither side: against the side with more room, over the card.
    expect(panelPlace({ left: 250, top: 80, right: 800, bottom: 220 }, area, size)).toEqual({ x: 8, y: 80 });
    expect(panelPlace({ left: 200, top: 80, right: 750, bottom: 220 }, area, size)).toEqual({ x: 692, y: 80 });
    // Low in the window: raised to stay inside; a window shorter than the editor: at its top.
    expect(panelPlace({ left: 200, top: 500, right: 300, bottom: 590 }, area, size)).toEqual({ x: 308, y: 272 });
    expect(panelPlace(card, { ...area, bottom: 200 }, size)).toEqual({ x: 308, y: 8 });
    // The photo's column starting at 240 on the page, the card above the window's top: inside both.
    expect(panelPlace({ left: 1000, top: -150, right: 1200, bottom: 100 }, { left: 240, top: 0, right: 1240, bottom: 600 }, size)).toEqual({ x: 692, y: 8 });
    // A card zoomed out of the frame has no editor.
    expect(inFrame(card, f)).toBe(true);
    expect(inFrame({ left: -300, top: 80, right: -10, bottom: 220 }, f)).toBe(false);
  });

  it('shows a margin around the photo, grown to any corner further out', () => {
    // A 4000 × 3000 photo: 5 % of 4000 = 200 on every side.
    expect(photoArea(4000, 3000, [])).toEqual({ x0: -200, y0: -200, x1: 4200, y1: 3200 });
    const inside = [{ x: 100, y: 100 }, { x: 600, y: 100 }, { x: 600, y: 800 }, { x: 100, y: 800 }];
    expect(photoArea(4000, 3000, [inside])).toEqual({ x0: -200, y0: -200, x1: 4200, y1: 3200 });
    // A card cut by the right edge, a corner 6.9 % out (276 px): that side reaches it, plus 2 % (80 px).
    const cut = [{ x: 3500, y: 1000 }, { x: 4276, y: 1100 }, { x: 4200, y: 2000 }, { x: 3400, y: 1900 }];
    expect(photoArea(4000, 3000, [inside, cut])).toEqual({ x0: -200, y0: -200, x1: 4356, y1: 3200 });
    // Shown, it only grows: a corner moved back in doesn't shrink it.
    expect(unionArea({ x0: -200, y0: -200, x1: 4356, y1: 3200 }, photoArea(4000, 3000, [inside]))).toEqual({ x0: -200, y0: -200, x1: 4356, y1: 3200 });
  });

  it('fits the photo to the frame’s edges, and zooms out past the fit to show the margin', () => {
    // A 4000 × 3000 photo in a frame 1000 wide (750 tall), with its 200-pixel margin: shown at 0.25.
    const m = fitFrame(1000, 800, 4000, 3000, photoArea(4000, 3000, []));
    expect(m).toEqual({ boxW: 1000, boxH: 750, baseW: 1100, baseH: 850, minZ: 750 / 850, photo: { x: 50, y: 50, w: 1000, h: 750 } });
    // The fit: the photo reaches the frame's edges, the margin beyond them (it can be moved into view).
    const fit = fitView(m);
    expect(fit).toEqual({ z: 1, x: -50, y: -50 });
    expect(movable(fit, m)).toBe(true);
    // Zoomed out as far as it goes: the whole canvas fits, centred; no further.
    const out = zoomAt(fit, m, 0.1, 500, 375);
    expect(out.z).toBeCloseTo(750 / 850);
    expect(out.x).toBeCloseTo((1000 - 1100 * (750 / 850)) / 2);
    expect(out.y).toBeCloseTo(0);
    expect(movable(out, m)).toBe(false);
    // Without a margin the fit is as before: the whole photo, centred.
    expect(fitView(f)).toEqual({ z: 1, x: 100, y: 0 });
  });
});
