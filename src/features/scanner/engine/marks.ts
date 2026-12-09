/**
 * The marks model (sandbox): what tells a print from its same-art twins (the promo pack's stamp, a date stamp, a serial
 * number, The List's icon) and the foil marks (the bottom line's ★ or •, the shooting star), read on the card's
 * 672 × 936 cut-out. The trainer's trainer/marks.py (tithies-scanner-trainer repo) makes it and reads it the same way:
 * - "card": the whole cut-out shrunk to 448 × 624 (area averaging): stamps, dates and serial numbers, wherever they are;
 * - "corner": x 0–336, y 730–936 at full size: the bottom line, The List's icon, the shooting star;
 * - both RGB, ImageNet-normalized, 1 × 3 × H × W;
 * - outputs "flags" (stamp, date, serial, list, shoot: probabilities; v2 adds "seen", the bottom corner in view) and
 *   "line" (dot, star, none).
 */
import type { MarksRead } from '../protocol';
import * as ort from './ort';
import { free, type CV, type Mat } from './opencv';
import { normTable } from './norm-table';

const CARD_W = 448;
const CARD_H = 624;
/** x0, y0, width, height of the corner in the cut-out (trainer: round(0.78 × 936) to 936, 0 to round(0.5 × 672)). */
const CORNER = [0, 730, 336, 206] as const;
const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];
const NORM = normTable((v, c) => (v - MEAN[c]) / STD[c]);

let session: { s: ort.InferenceSession; backend: 'webgpu' | 'wasm' } | null = null;

export const hasMarksModel = () => !!session;

export async function loadMarksModel(bytes: ArrayBuffer, prefer: 'webgpu' | 'wasm' = 'webgpu'): Promise<'webgpu' | 'wasm'> {
  await session?.s.release();
  session = null;
  const tries: ('webgpu' | 'wasm')[] = prefer === 'webgpu' && 'gpu' in navigator ? ['webgpu', 'wasm'] : ['wasm'];
  let lastError: unknown;
  for (const ep of tries) {
    try {
      const s = await ort.InferenceSession.create(new Uint8Array(bytes), { executionProviders: [ep], graphOptimizationLevel: 'all', logSeverityLevel: 3, ...ort.GPU_OUTPUTS(ep) });
      session = { s, backend: ep };
      return ep;
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

/**
 * A window (x0, y0, w × h) of a continuous RGB Mat (CV_8UC3) as a 1 × 3 × h × w ImageNet-normalized tensor. Read from
 * the whole Mat with offsets: OpenCV.js's clone of an roi() keeps its parent's row stride, and its `data` then covers
 * only part of the rows (the corner was read wrong that way, 2026-12-02).
 */
function rgbTensor(rgb: Mat, x0 = 0, y0 = 0, w: number = rgb.cols, h: number = rgb.rows): ort.Tensor {
  if (!rgb.isContinuous()) throw new Error('rgbTensor: the Mat must be continuous');
  const stride = rgb.cols * 3;
  const data: Uint8Array = rgb.data;
  const plane = w * h;
  const t = new Float32Array(3 * plane);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y0 + y) * stride + (x0 + x) * 3;
      const o = y * w + x;
      for (let c = 0; c < 3; c++) t[o + c * plane] = NORM[c * 256 + data[i + c]];
    }
  }
  return new ort.Tensor('float32', t, [1, 3, h, w]);
}

/** The marks read on a cut-out (RGBA, 672 × 936). */
export async function readMarks(cv: CV, card: Mat): Promise<MarksRead> {
  if (!session) throw new Error('The marks model is not loaded');
  const rgb = new cv.Mat();
  const small = new cv.Mat();
  try {
    cv.cvtColor(card, rgb, cv.COLOR_RGBA2RGB);
    cv.resize(rgb, small, new cv.Size(CARD_W, CARD_H), 0, 0, cv.INTER_AREA);
    const s = session.s;
    // Both outputs come back together (runOrt).
    const out = await ort.runOrt('marks', () => s, { card: rgbTensor(small), corner: rgbTensor(rgb, ...CORNER) });
    const f = out.flags.data as Float32Array;
    const l = out.line.data as Float32Array;
    return { stamp: f[0], date: f[1], serial: f[2], list: f[3], shoot: f[4], ...(f.length > 5 ? { seen: f[5] } : {}), line: [l[0], l[1], l[2]] };
  } finally {
    free(rgb, small);
  }
}
