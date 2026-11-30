import { centerOn, clampView, FIT, fitFrame, MAX_ZOOM, onScreen, panBy, zoomAt } from '@/features/scanner/ui/photo-view';

// A 4000 × 3000 photo in a frame 1000 wide, at most 600 tall: the whole photo is 800 × 600, centred.
const f = fitFrame(1000, 600, 4000, 3000);

describe('the photo viewer', () => {
  it('fits the whole photo, centred, in a frame as tall as the photo at most', () => {
    expect(f).toEqual({ boxW: 1000, boxH: 600, baseW: 800, baseH: 600 });
    expect(clampView(FIT, f)).toEqual({ z: 1, x: 100, y: 0 });
    // A wide photo: the frame is only as tall as the photo.
    expect(fitFrame(1000, 600, 4000, 1000)).toEqual({ boxW: 1000, boxH: 250, baseW: 1000, baseH: 250 });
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
});
