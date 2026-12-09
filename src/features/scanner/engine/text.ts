/**
 * Text on a card (sandbox): PaddlePaddle's PP-OCRv5 mobile models (Apache-2.0) through onnxruntime. The text
 * detector (DB) finds the lines of a card cut-out, a recognizer (CTC) reads each. The same steps as the
 * trainer's trainer/ocr.py (tithies-scanner-trainer repo), so both read the same text:
 * - detection: the cut-out (BGR) resized to multiples of 32 (longest side at most 960), ImageNet normalization;
 *   the probability map above 0.3 → contours; a contour's mean probability at least 0.6; its rotated rectangle
 *   grown by area × 1.5 ÷ perimeter on each side;
 * - recognition: each line straightened (perspective, cubic), 48 px tall, (x/255 − 0.5)/0.5; lines sorted by
 *   width ÷ height and read 16 at a time, the batch padded to a fixed width (WIDTHS: on WebGPU each new input
 *   width compiles new shaders); greedy CTC decoding (0 = blank).
 */
import * as ort from './ort';
import { bestClasses, ctcHeadModel, decodeBest } from './ctc-head';
import { normTable } from './norm-table';
import { free, type CV, type Mat } from './opencv';

export type TextModel = 'det' | 'latin' | 'main' | 'korean' | 'cyrillic';

export interface TextLine {
  /** Centre height and left edge, as shares of the card's height and width. */
  y: number;
  x: number;
  /** Height, as a share of the card's height. */
  h: number;
  text: string;
  /** Mean probability of the characters read. */
  conf: number;
}

/** Each model's session; a recognizer with a large alphabet has its decoding head (engine/ctc-head.ts) on WebGPU. */
const sessions = new Map<TextModel, { s: ort.InferenceSession; backend: 'webgpu' | 'wasm'; head?: ort.InferenceSession }>();

/** The recognizers decoded on the GPU, each with its head's keepDims (two heads must differ: engine/ctc-head.ts). The
 * Latin and Cyrillic ones (838 and 852 characters, a few MB a batch) are decoded here. */
const HEADS: Partial<Record<TextModel, 0 | 1>> = { main: 0, korean: 1 };
const dictionaries = new Map<TextModel, string[]>();

export const hasTextModel = (m: TextModel) => sessions.has(m);

/** A recognizer's characters as its inference.yml lists them: CTC's blank comes first, a space last. */
export async function loadTextModel(name: TextModel, bytes: ArrayBuffer, chars?: string[], prefer: 'webgpu' | 'wasm' = 'webgpu'): Promise<'webgpu' | 'wasm'> {
  const old = sessions.get(name);
  await old?.s.release();
  await old?.head?.release();
  sessions.delete(name);
  if (name !== 'det') {
    if (!chars?.length) throw new Error(`No characters for the ${name} recognizer`);
    dictionaries.set(name, ['', ...chars, ' ']);
  }
  const tries: ('webgpu' | 'wasm')[] = prefer === 'webgpu' && 'gpu' in navigator ? ['webgpu', 'wasm'] : ['wasm'];
  let lastError: unknown;
  for (const ep of tries) {
    try {
      // logSeverityLevel 3: the converted models' notices about unused weights are not errors.
      const s = await ort.InferenceSession.create(new Uint8Array(bytes), { executionProviders: [ep], graphOptimizationLevel: 'all', logSeverityLevel: 3, ...ort.GPU_OUTPUTS(ep) });
      const keep = HEADS[name];
      const head = ep === 'webgpu' && keep !== undefined ? await ort.InferenceSession.create(ctcHeadModel(keep), { executionProviders: [ep], ...ort.GPU_OUTPUTS(ep) }) : undefined;
      sessions.set(name, { s, backend: ep, ...(head ? { head } : {}) });
      return ep;
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

function session(name: TextModel): ort.InferenceSession {
  const s = sessions.get(name);
  if (!s) throw new Error(`The ${name} text model is not loaded`);
  return s.s;
}

/** The recognizers' input widths (a batch is padded to the first that holds its widest line), and lines per run. */
export const WIDTHS = [160, 320, 480, 640, 800, 960, 1280, 1600, 2400, 3200];
export const BATCH = 16;
/**
 * A batch's lines go through the recognizer at most this many columns (lines × width) a run, each still padded to the
 * batch's width: past about 10 500 columns a run gets 3–5 times slower on the test machine's GPU (16 lines at 960 px:
 * 2.8 s, 10 lines: 0.4 s; 10 at 1280 px: 2.5 s, 8: 0.75 s; 2026-12-09), and a line reads the same whatever the
 * other lines of its run (the same width and pixels: the same output, bit for bit).
 */
export const RUN_COLUMNS = 10240;
/** Lines per recognizer run at width W. */
export const runLines = (W: number) => Math.max(1, Math.floor(RUN_COLUMNS / W));

const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];
/** The detector's normalization (ImageNet's) and the recognizers' ((x − 0.5) / 0.5), by channel 0 blue, 1 green, 2 red. */
const DET_NORM = normTable((v, c) => (v - MEAN[c]) / STD[c]);
const REC_NORM = normTable((v) => (v - 0.5) / 0.5);

/** An RGBA Mat as a 1 × 3 × H × W float tensor in B, G, R order (the models were trained on BGR), normalized by `norm`
 * (a normTable). */
function bgrTensor(rgba: Mat, norm: Float32Array, out?: Float32Array, offset = 0, width = rgba.cols): Float32Array {
  const { rows, cols } = rgba;
  const data: Uint8Array = rgba.data;
  const plane = rows * width;
  const t = out ?? new Float32Array(3 * plane);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const i = (y * cols + x) * 4;
      const o = offset + y * width + x;
      // Channel 0 is blue, 1 green, 2 red.
      t[o] = norm[data[i + 2]];
      t[o + plane] = norm[256 + data[i + 1]];
      t[o + 2 * plane] = norm[512 + data[i]];
    }
  }
  return t;
}

export interface TextBox {
  /** Top-left, top-right, bottom-right, bottom-left, in the cut-out's pixels. */
  pts: [number, number][];
  score: number;
}

/** Top-left, top-right, bottom-right, bottom-left for a near-horizontal box (trainer: order_box). */
function orderBox(pts: [number, number][]): [number, number][] {
  const byX = [...pts].sort((a, b) => a[0] - b[0]);
  const [tl, bl] = byX.slice(0, 2).sort((a, b) => a[1] - b[1]);
  const [tr, br] = byX.slice(2).sort((a, b) => a[1] - b[1]);
  return [tl, tr, br, bl];
}

/** The text lines of a card cut-out (RGBA), top to bottom. */
export async function detectText(cv: CV, card: Mat, limit = 960, thresh = 0.3, boxThresh = 0.6, unclip = 1.5, times?: { run: number; post: number }): Promise<TextBox[]> {
  const h = card.rows;
  const w = card.cols;
  const s = Math.max(h, w) > limit ? limit / Math.max(h, w) : 1;
  const nh = Math.max(32, Math.round((h * s) / 32) * 32);
  const nw = Math.max(32, Math.round((w * s) / 32) * 32);
  const resized = new cv.Mat();
  const bin = new cv.Mat();
  const contours = new cv.MatVector();
  const hierarchy = new cv.Mat();
  let probMat: Mat | null = null;
  try {
    cv.resize(card, resized, new cv.Size(nw, nh), 0, 0, cv.INTER_LINEAR);
    const input = new ort.Tensor('float32', bgrTensor(resized, DET_NORM), [1, 3, nh, nw]);
    const sess = session('det');
    const t0 = performance.now();
    const out = await ort.runOrt('det', () => sess, { [sess.inputNames[0]]: input });
    const prob = out[sess.outputNames[0]].data as Float32Array;
    const t1 = performance.now();
    probMat = cv.matFromArray(nh, nw, cv.CV_32F, prob);
    cv.threshold(probMat, bin, thresh, 1, cv.THRESH_BINARY);
    bin.convertTo(bin, cv.CV_8U);
    cv.findContours(bin, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);
    const boxes: TextBox[] = [];
    const n = Math.min(contours.size(), 1000);
    for (let i = 0; i < n; i++) {
      const c = contours.get(i);
      try {
        if (c.rows < 4) continue;
        const rect = cv.minAreaRect(c);
        if (Math.min(rect.size.width, rect.size.height) < 3) continue;
        // The contour's mean probability, over its bounding box only: the polygon filled there, shifted, covers
        // the same pixels as on the whole map (the trainer's full-size mask), so the mean is the same.
        const r = cv.boundingRect(c);
        const mask = cv.Mat.zeros(r.height, r.width, cv.CV_8U);
        const one = new cv.MatVector();
        one.push_back(c);
        cv.fillPoly(mask, one, new cv.Scalar(1), cv.LINE_8, 0, new cv.Point(-r.x, -r.y));
        const roi = probMat.roi(r);
        const score = cv.countNonZero(mask) ? cv.mean(roi, mask)[0] : 0;
        free(mask, one, roi);
        if (score < boxThresh) continue;
        const area = cv.contourArea(c);
        const perim = cv.arcLength(c, true);
        const d = (area * unclip) / Math.max(perim, 1e-6);
        const grown = { center: rect.center, size: { width: rect.size.width + 2 * d, height: rect.size.height + 2 * d }, angle: rect.angle };
        const pts = (cv.RotatedRect.points(grown) as { x: number; y: number }[]).map((p): [number, number] => [(p.x * w) / nw, (p.y * h) / nh]);
        boxes.push({ pts: orderBox(pts), score });
      } finally {
        free(c);
      }
    }
    const mean = (b: TextBox, k: 0 | 1) => b.pts.reduce((s2, p) => s2 + p[k], 0) / 4;
    if (times) {
      times.run += t1 - t0;
      times.post += performance.now() - t1;
    }
    return boxes.sort((a, b) => mean(a, 1) - mean(b, 1) || mean(a, 0) - mean(b, 0));
  } finally {
    free(resized, bin, contours, hierarchy, probMat);
  }
}

/** Runs the detector and a recognizer once on blank input (their WebGPU shaders compile now, not on the first card). */
export async function warmText(cv: CV, name: TextModel, widths: readonly number[] = [1280]): Promise<void> {
  const blank = new cv.Mat(936, 672, cv.CV_8UC4, new cv.Scalar(255, 255, 255, 255));
  try {
    if (sessions.has('det')) await detectText(cv, blank);
    for (const w of widths) {
      const crop = new cv.Mat(48, w, cv.CV_8UC4, new cv.Scalar(255, 255, 255, 255));
      try {
        await recognize(cv, name, [crop]);
      } finally {
        free(crop);
      }
    }
  } finally {
    free(blank);
  }
}

/** A box straightened out of the cut-out (trainer: crop_box). */
export function cropBox(cv: CV, card: Mat, pts: [number, number][]): Mat {
  const dist = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const w = Math.max(2, Math.floor(Math.max(dist(pts[0], pts[1]), dist(pts[3], pts[2]))));
  const h = Math.max(2, Math.floor(Math.max(dist(pts[0], pts[3]), dist(pts[1], pts[2]))));
  const src = cv.matFromArray(4, 1, cv.CV_32FC2, pts.flat());
  const dst = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, w, 0, w, h, 0, h]);
  const m = cv.getPerspectiveTransform(src, dst);
  const out = new cv.Mat();
  try {
    cv.warpPerspective(card, out, m, new cv.Size(w, h), cv.INTER_CUBIC, cv.BORDER_REPLICATE);
    return out;
  } finally {
    free(src, dst, m);
  }
}

/** The bottom band's second read (trainer: verify.BOTTOM_AGAIN): the cut-out from y ≥ AGAIN_Y enlarged AGAIN_SCALE×
 * (cubic), its lines found (longest side up to AGAIN_LIMIT) and read with the Latin recognizer. */
export const AGAIN_Y = 0.86;
export const AGAIN_SCALE = 2;
export const AGAIN_LIMIT = 2000;

/** The bottom band of a card cut-out (RGBA, W × H) found and read again, enlarged: its lines in the cut-out's
 * coordinates (as shares of W and H, as findText's). */
export async function readBottomAgain(cv: CV, card: Mat): Promise<{ y: number; x: number; h: number; text: string; conf: number; chars?: number[] }[]> {
  const W = card.cols;
  const H = card.rows;
  const y0 = Math.floor(AGAIN_Y * H);
  const k = AGAIN_SCALE;
  const roi = card.roi(new cv.Rect(0, y0, W, H - y0));
  const band = new cv.Mat();
  const crops: Mat[] = [];
  try {
    cv.resize(roi, band, new cv.Size(Math.round(W * k), Math.round((H - y0) * k)), 0, 0, cv.INTER_CUBIC);
    const boxes = await detectText(cv, band, AGAIN_LIMIT);
    if (!boxes.length) return [];
    for (const b of boxes) crops.push(cropBox(cv, band, b.pts));
    const reads = await recognize(cv, 'latin', crops);
    return boxes.map((b, i) => ({
      y: (b.pts.reduce((s2, q) => s2 + q[1], 0) / 4 / k + y0) / H,
      x: Math.min(...b.pts.map((q) => q[0])) / k / W,
      h: (b.pts[3][1] - b.pts[0][1]) / k / H,
      text: reads[i].text,
      conf: reads[i].conf,
      ...(reads[i].chars.length === reads[i].text.length ? { chars: reads[i].chars } : {}),
    }));
  } finally {
    free(roi, band, ...crops);
  }
}

/** Reads line crops (RGBA) with a recognizer: the text, its mean confidence, and each character's (the year's digits
 * count only when read surely: print-check.ts printedYear). */
export async function recognize(cv: CV, name: TextModel, crops: Mat[], batch = BATCH): Promise<{ text: string; conf: number; chars: number[] }[]> {
  const chars = dictionaries.get(name);
  if (!chars) throw new Error(`The ${name} recognizer is not loaded`);
  const sess = session(name);
  const head = sessions.get(name)?.head;
  const out: { text: string; conf: number; chars: number[] }[] = new Array(crops.length);
  const ratio = (m: Mat) => m.cols / Math.max(1, m.rows);
  // Stable: equal ratios keep their order (as Python's sorted).
  const order = crops.map((_, i) => i).sort((a, b) => ratio(crops[a]) - ratio(crops[b]) || a - b);
  for (let start = 0; start < order.length; start += batch) {
    const idx = order.slice(start, start + batch);
    const widths = idx.map((i) => Math.min(3200, Math.max(16, Math.ceil((48 * crops[i].cols) / Math.max(1, crops[i].rows)))));
    const W = WIDTHS.find((w) => w >= Math.max(...widths)) ?? WIDTHS[WIDTHS.length - 1];
    const plane = 48 * W;
    // Only the lines there are (padding the batch to 16 lines on WebGPU was slower than compiling the shapes).
    const rowsIn = idx.length;
    const x = new Float32Array(rowsIn * 3 * plane);
    idx.forEach((i, k) => {
      const r = new cv.Mat();
      try {
        cv.resize(crops[i], r, new cv.Size(widths[k], 48), 0, 0, cv.INTER_LINEAR);
        // Written into this line's slot; the rest of the width stays 0 (the padding).
        bgrTensor(r, REC_NORM, x.subarray(k * 3 * plane, (k + 1) * 3 * plane), 0, W);
      } finally {
        free(r);
      }
    });
    // The batch in runs of at most RUN_COLUMNS columns, every line at the batch's width W.
    const per = runLines(W);
    for (let a = 0; a < rowsIn; a += per) {
      const n = Math.min(per, rowsIn - a);
      const feeds = { [sess.inputNames[0]]: new ort.Tensor('float32', x.slice(a * 3 * plane, (a + n) * 3 * plane), [n, 3, 48, W]) };
      let best: ArrayLike<number | bigint>;
      let prob: ArrayLike<number>;
      let T: number;
      if (head) {
        // Each time step's best class and its probability, worked out on the GPU (engine/ctc-head.ts).
        const res = await ort.runOrt(name, () => sess, feeds, undefined, (o) => head.run({ x: o[sess.outputNames[0]] }));
        best = res.i.data as BigInt64Array;
        prob = res.m.data as Float32Array;
        T = res.m.dims[1];
      } else {
        const res = await ort.runOrt(name, () => sess, feeds);
        const t = res[sess.outputNames[0]];
        const [, steps, C] = t.dims as number[];
        ({ best, prob } = bestClasses(t.data as Float32Array, n * steps, C));
        T = steps;
      }
      for (let k = 0; k < n; k++) out[idx[a + k]] = decodeBest(best, prob, k, T, chars);
    }
  }
  return out;
}

/**
 * Times a recognizer on blank lines at each [lines, width] shape, twice (developer tuning, from the console): on WebGPU
 * the first run of a new shape compiles its shaders, so first − second is what the shape's first use costs.
 */
export async function benchShapes(cv: CV, model: Exclude<TextModel, 'det'>, shapes: readonly [number, number][]): Promise<{ n: number; w: number; first: number; second: number }[]> {
  const out: { n: number; w: number; first: number; second: number }[] = [];
  for (const [n, w] of shapes) {
    const crops = Array.from({ length: n }, () => new cv.Mat(48, w, cv.CV_8UC4, new cv.Scalar(255, 255, 255, 255)));
    try {
      const times: number[] = [];
      for (let i = 0; i < 2; i++) {
        const t = performance.now();
        await recognize(cv, model, crops);
        times.push(Math.round(performance.now() - t));
      }
      out.push({ n, w, first: times[0], second: times[1] });
    } finally {
      free(...crops);
    }
  }
  return out;
}

/**
 * Times the OCR models (developer tuning, from the console): the detector on a card cut-out (its run, read-back
 * included, and its post-processing), and a recognizer on `lines` blank lines at each width.
 */
export async function benchText(cv: CV, card: Mat | null, o: { runs: number; widths: readonly number[]; lines: number; model: Exclude<TextModel, 'det'>; profile?: boolean }) {
  const blank = card ? null : new cv.Mat(936, 672, cv.CV_8UC4, new cv.Scalar(255, 255, 255, 255));
  const det: { run: number; post: number; boxes: number }[] = [];
  const rec: Record<string, number[]> = {};
  // GPU time per kernel type (ms), when this onnxruntime build reports it (the JSEP one does).
  const kernels: Record<string, number> = {};
  const webgpu = ort.env.webgpu as unknown as { profiling?: unknown };
  const before = webgpu.profiling;
  if (o.profile) webgpu.profiling = { mode: 'default', ondata: (d: { kernelType: string; startTime: number; endTime: number }) => (kernels[d.kernelType] = (kernels[d.kernelType] ?? 0) + (d.endTime - d.startTime) / 1e6) };
  try {
    if (sessions.has('det')) {
      for (let i = 0; i < o.runs; i++) {
        const t = { run: 0, post: 0 };
        const boxes = await detectText(cv, card ?? blank, 960, 0.3, 0.6, 1.5, t);
        det.push({ run: Math.round(t.run), post: Math.round(t.post), boxes: boxes.length });
      }
    }
    for (const w of o.widths) {
      const crops = Array.from({ length: o.lines }, () => new cv.Mat(48, w, cv.CV_8UC4, new cv.Scalar(255, 255, 255, 255)));
      try {
        rec[w] = [];
        for (let i = 0; i < o.runs; i++) {
          const t = performance.now();
          await recognize(cv, o.model, crops);
          rec[w].push(Math.round(performance.now() - t));
        }
      } finally {
        free(...crops);
      }
    }
  } finally {
    free(blank);
    if (o.profile) webgpu.profiling = before;
  }
  return { det, rec, kernels: Object.fromEntries(Object.entries(kernels).map(([k, v]) => [k, Math.round(v)])) };
}
