/**
 * The Scanner's engine: a sandboxed page (manifest `sandbox.pages`) the Scanner page loads in a
 * hidden iframe. Sandboxed pages may build functions from strings, which OpenCV.js and
 * onnxruntime-web need; they have no storage, no extension APIs and an opaque origin, so the page
 * sends every byte in (photos, model, WebAssembly) and keeps every result. Requests run one at a
 * time, in order, except the visual print check: it runs on its own workers (engine/visual-pool.ts)
 * while the GPU reads the next cards' text.
 */
import { bench, currentBackend, featuresMany, initOrt, loadModel, matToImageData, ortVersion, warpCard } from '@/features/scanner/engine/features';
import { loadDetector, runDetector } from '@/features/scanner/engine/detector';
import { free, loadOpenCv, type CV, type Mat } from '@/features/scanner/engine/opencv';
import { CHECK_H, CHECK_W, visualCheck } from '@/features/scanner/engine/print-visual';
import { VisualPool } from '@/features/scanner/engine/visual-pool';
import { benchText, cropBox, detectText, loadTextModel, readBottomAgain, recognize, warmText, type TextBox } from '@/features/scanner/engine/text';
import { loadMarksModel, readMarks } from '@/features/scanner/engine/marks';
import { quadSize } from '@/features/scanner/geometry';
import { CHANNEL, type CardFeatures, type DetectedCard, type EngineCall, type EngineReply, type EngineRequest, type EngineResults, type Features } from '@/features/scanner/protocol';

interface Photo {
  full: Mat;
  width: number;
  height: number;
}

const photos = new Map<string, Photo>();

/** Cards cut out for the print and language checks: the 672 × 936 cut-out, its text lines once found, and the
 * lines straightened out as they're read (crops[i] for boxes[i]). */
interface Detail {
  card: Mat;
  boxes?: TextBox[];
  crops?: (Mat | undefined)[];
}
const details = new Map<string, Detail>();

function detail(id: string): Detail {
  const d = details.get(id);
  if (!d) throw new Error(`Unknown card cut-out ${id}`);
  return d;
}

/** A box's place on the cut-out, as shares of it (the trainer's: y the mean, x the leftmost, h left side's height). */
function boxGeo(p: [number, number][]) {
  return {
    y: p.reduce((s2, q) => s2 + q[1], 0) / 4 / CHECK_H,
    x: Math.min(...p.map((q) => q[0])) / CHECK_W,
    h: (p[3][1] - p[0][1]) / CHECK_H,
  };
}

function dropDetail(id: string) {
  const d = details.get(id);
  if (d) free(d.card, ...(d.crops ?? []));
  details.delete(id);
}
let cv: CV | null = null;
/** The visual check's workers (null: none could start here, so it runs on this thread). */
let pool: Promise<VisualPool | null> = Promise.resolve(null);

function startPool(size?: number): Promise<VisualPool | null> {
  return (async () => {
    const p = new VisualPool(size);
    const ok = await p.ready;
    console.info(ok ? `[scanner] visual check on ${p.size} workers` : '[scanner] visual check on the engine thread (no workers)');
    return ok ? p : null;
  })().catch(() => null);
}

function bitmapToMat(c: CV, bitmap: ImageBitmap): Mat {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0);
  const data = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
  bitmap.close();
  return c.matFromImageData(data);
}

function needCv(): CV {
  if (!cv) throw new Error('The engine is not started');
  return cv;
}

function photo(id: string): Photo {
  const p = photos.get(id);
  if (!p) throw new Error(`Unknown photo ${id}`);
  return p;
}

const featureBuffers = (f: Features): ArrayBuffer[] => Object.values(f.vectors).map((v) => v.buffer as ArrayBuffer);

/** Time spent on each request type, and calls (the developer page's 'stats', to see what sets the pace). */
let stats: Record<string, { ms: number; calls: number }> = {};
let statsSince = performance.now();
/** Each request's [type, start, end] (ms since the last reset), kept while asked (the 'stats' request's `timeline`). */
let timeline: [string, number, number][] | null = null;

type Handled<T extends EngineRequest['type']> = { result: EngineResults[T]; transfer?: Transferable[] };

async function handle(req: EngineRequest): Promise<Handled<EngineRequest['type']>> {
  switch (req.type) {
    case 'init': {
      ({ cv } = await loadOpenCv());
      initOrt(req.ortWasm);
      // Started now (each loads its own OpenCV.js in a second or two), used from the first visual check.
      pool = startPool();
      const result: EngineResults['init'] = {
        opencv: String(cv.getBuildInformation?.().match(/OpenCV (\d+\.\d+\.\d+)/)?.[1] ?? '4.x'),
        ort: ortVersion(),
        webgpu: 'gpu' in navigator && !!(await (navigator as Navigator & { gpu: { requestAdapter(): Promise<unknown> } }).gpu.requestAdapter().catch(() => null)),
        backend: currentBackend(),
      };
      return { result };
    }
    case 'loadModel': {
      const t0 = performance.now();
      const backend = await loadModel(req.bytes);
      return { result: { backend, ms: performance.now() - t0 } };
    }
    case 'loadDetector': {
      const t0 = performance.now();
      const r = await loadDetector(req.bytes);
      return { result: { ...r, ms: performance.now() - t0 } };
    }
    case 'loadPhoto': {
      const c = needCv();
      const old = photos.get(req.photoId);
      if (old) free(old.full);
      const { width, height } = req.bitmap;
      photos.set(req.photoId, { full: bitmapToMat(c, req.bitmap), width, height });
      return { result: { width, height } };
    }
    case 'detect': {
      const c = needCv();
      const t0 = performance.now();
      const p = photo(req.photoId);
      const cards: DetectedCard[] = (await runDetector(c, p.full, req.options.modelThreshold)).map((f) => ({ quad: f.quad, score: f.score, source: 'model' }));
      const result: EngineResults['detect'] = { width: p.width, height: p.height, cards, ms: performance.now() - t0 };
      return { result };
    }
    case 'cardFeatures': {
      const c = needCv();
      const t0 = performance.now();
      const full = photo(req.photoId).full;
      const mats: Mat[] = [];
      try {
        // Each card upright and turned 180°: [card 1, card 1 turned, card 2, …].
        for (const quad of req.quads) {
          const card = warpCard(c, full, quad);
          const turned = new c.Mat();
          c.rotate(card, turned, c.ROTATE_180);
          mats.push(card, turned);
        }
        const feats = await featuresMany(c, mats, req.runs);
        const cards: CardFeatures[] = [];
        for (let i = 0; i < req.quads.length; i++) {
          const crop = await createImageBitmap(matToImageData(c, mats[2 * i]));
          cards.push({ crop, heightPx: quadSize(req.quads[i]).h, upright: feats[2 * i], turned: feats[2 * i + 1] });
        }
        const transfer = cards.flatMap((x) => [x.crop, ...featureBuffers(x.upright), ...featureBuffers(x.turned)]);
        return { result: { cards, ms: performance.now() - t0 }, transfer };
      } finally {
        free(...mats);
      }
    }
    case 'bench':
      return { result: await bench(req) };
    case 'visualWorkers': {
      (await pool)?.dispose();
      pool = req.count > 0 ? startPool(req.count) : Promise.resolve(null);
      return { result: { workers: (await pool)?.size ?? 0 } };
    }
    case 'stats': {
      const result = { since: Math.round(performance.now() - statsSince), byType: Object.fromEntries(Object.entries(stats).map(([k, v]) => [k, { ms: Math.round(v.ms), calls: v.calls }])), timeline: timeline ?? undefined };
      if (req.reset) {
        stats = {};
        statsSince = performance.now();
        timeline = req.timeline ? [] : null;
      }
      return { result };
    }
    case 'benchText':
      return { result: await benchText(needCv(), req.detailId ? detail(req.detailId).card : null, { runs: req.runs, widths: req.widths ?? [480, 960], lines: req.lines ?? 10, model: req.model ?? 'latin', profile: req.profile }) };
    case 'loadTextModel': {
      needCv();
      const t0 = performance.now();
      const backend = await loadTextModel(req.name, req.bytes, req.chars, req.prefer);
      return { result: { backend, ms: performance.now() - t0 } };
    }
    case 'cardDetail': {
      const c = needCv();
      const t0 = performance.now();
      dropDetail(req.detailId);
      details.set(req.detailId, { card: warpCard(c, photo(req.photoId).full, req.quad, CHECK_W, CHECK_H) });
      return { result: { ms: performance.now() - t0 } };
    }
    case 'findText': {
      const c = needCv();
      const t0 = performance.now();
      const d = detail(req.detailId);
      if (!d.boxes) {
        d.boxes = await detectText(c, d.card);
        d.crops = [];
      }
      return { result: { boxes: d.boxes.map((b) => boxGeo(b.pts)), ms: performance.now() - t0 } };
    }
    case 'readText': {
      const c = needCv();
      const t0 = performance.now();
      const d = detail(req.detailId);
      if (!d.boxes || !d.crops) throw new Error('findText first');
      const crops = d.crops;
      const boxes = d.boxes;
      const reads = await recognize(c, req.model, req.lines.map((i) => (crops[i] ??= cropBox(c, d.card, boxes[i].pts))));
      const lines = req.lines.map((i, k) => ({ ...boxGeo(d.boxes![i].pts), text: reads[k].text, conf: reads[k].conf, ...(reads[k].chars.length === reads[k].text.length ? { chars: reads[k].chars } : {}) }));
      return { result: { lines, ms: performance.now() - t0 } };
    }
    case 'readBottomAgain': {
      const c = needCv();
      const t0 = performance.now();
      const lines = await readBottomAgain(c, detail(req.detailId).card);
      return { result: { lines, ms: performance.now() - t0 } };
    }
    case 'checkPrint': {
      const c = needCv();
      const t0 = performance.now();
      const d = detail(req.detailId);
      const pics = req.pictures.map((b) => bitmapToMat(c, b));
      try {
        const workers = await pool;
        let r: ReturnType<typeof visualCheck> | null = null;
        if (workers) r = await workers.check(c, d.card, pics).catch(() => null);
        // No workers (or they failed): the same check on this thread.
        r ??= visualCheck(c, d.card, pics);
        return { result: { ...r, ms: performance.now() - t0 } };
      } finally {
        free(...pics);
      }
    }
    case 'warmText': {
      const c = needCv();
      const t0 = performance.now();
      await warmText(c, req.model, req.widths);
      return { result: { ms: performance.now() - t0 } };
    }
    case 'loadMarksModel': {
      needCv();
      const t0 = performance.now();
      const backend = await loadMarksModel(req.bytes, req.prefer);
      return { result: { backend, ms: performance.now() - t0 } };
    }
    case 'readMarks': {
      const c = needCv();
      const t0 = performance.now();
      const r = await readMarks(c, detail(req.detailId).card);
      return { result: { ...r, ms: performance.now() - t0 } };
    }
    case 'releaseDetail': {
      if (req.detailId) dropDetail(req.detailId);
      else for (const id of [...details.keys()]) dropDetail(id);
      return { result: null };
    }
    case 'releasePhoto': {
      const p = photos.get(req.photoId);
      if (p) free(p.full);
      photos.delete(req.photoId);
      return { result: null };
    }
  }
}

let queue: Promise<unknown> = Promise.resolve();

/** Requests that don't wait their turn: the visual check runs on the workers while the GPU reads other cards. */
const ALONGSIDE = new Set<EngineRequest['type']>(['checkPrint']);


window.addEventListener('message', (e: MessageEvent) => {
  if (e.source !== window.parent) return;
  const msg = e.data as EngineCall;
  if (msg?.channel !== CHANNEL || typeof msg.id !== 'number') return;
  const work = async () => {
    let reply: EngineReply;
    let transfer: Transferable[] = [];
    const t0 = performance.now();
    try {
      const out = await handle(msg.request);
      reply = { channel: CHANNEL, id: msg.id, ok: true, result: out.result };
      transfer = out.transfer ?? [];
    } catch (err) {
      reply = { channel: CHANNEL, id: msg.id, ok: false, error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) };
    }
    if (msg.request.type !== 'stats') {
      const st = (stats[msg.request.type] ??= { ms: 0, calls: 0 });
      st.ms += performance.now() - t0;
      st.calls++;
      timeline?.push([msg.request.type, Math.round(t0 - statsSince), Math.round(performance.now() - statsSince)]);
    }
    // The parent is the Scanner page; a sandboxed page has an opaque origin, so '*' is the only target it can name.
    window.parent.postMessage(reply, '*', transfer);
  };
  if (ALONGSIDE.has(msg.request.type) || msg.request.type === 'stats') void work();
  else queue = queue.then(work);
});

window.parent.postMessage({ channel: CHANNEL, hello: true }, '*');
