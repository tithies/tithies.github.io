/**
 * The Scanner's engine: a sandboxed page (manifest `sandbox.pages`) the Scanner page loads in a
 * hidden iframe. Sandboxed pages may build functions from strings, which OpenCV.js and
 * onnxruntime-web need; they have no storage, no extension APIs and an opaque origin, so the page
 * sends every byte in (photos, model, WebAssembly) and keeps every result.
 *
 * Requests run side by side: while one waits for the GPU, another prepares its input or reads its results (OpenCV,
 * JavaScript). The models' runs go one at a time through engine/ort.ts runOrt; the requests that load or replace a
 * model, warm one up or time one wait for the others and run alone (EXCLUSIVE); the visual print check runs on its own
 * workers (engine/visual-pool.ts). A photo or cut-out released while a request uses it is freed when that request ends.
 */
import { bench, currentBackend, featuresMany, initOrt, loadModel, matToImageData, ortVersion, warpCard } from '@/features/scanner/engine/features';
import { loadDetector, runDetector } from '@/features/scanner/engine/detector';
import { free, loadOpenCv, type CV, type Mat } from '@/features/scanner/engine/opencv';
import { CHECK_H, CHECK_W, visualCheck } from '@/features/scanner/engine/print-visual';
import { VisualPool } from '@/features/scanner/engine/visual-pool';
import { benchShapes, benchText, cropBox, detectText, loadTextModel, readBottomAgain, recognize, warmText, type TextBox } from '@/features/scanner/engine/text';
import { benchMarks, loadMarksModel, readMarks } from '@/features/scanner/engine/marks';
import { Mutex, ortStats } from '@/features/scanner/engine/ort';
import { quadSize } from '@/features/scanner/geometry';
import { CHANNEL, type CardFeatures, type DetectedCard, type EngineCall, type EngineReply, type EngineRequest, type EngineResults, type Features } from '@/features/scanner/protocol';

/** Something a request may use across its awaits: freed once released and no request holds it. */
interface Held {
  pins: number;
  released: boolean;
  free: () => void;
}

interface Photo extends Held {
  full: Mat;
  width: number;
  height: number;
}

const photos = new Map<string, Photo>();

/** Cards cut out for the print and language checks: the 672 × 936 cut-out, its text boxes once found (`found`: the
 * text detector's run, shared by the requests asking), and the lines straightened out as they're read (crops[i] for
 * box i). */
interface Detail extends Held {
  card: Mat;
  found?: Promise<TextBox[]>;
  crops: (Mat | undefined)[];
}
const details = new Map<string, Detail>();

/** Runs `fn` with the photo or cut-out `id` held (not freed meanwhile, even if released). */
async function holding<T extends Held, R>(map: Map<string, T>, id: string, what: string, fn: (x: T) => Promise<R> | R): Promise<R> {
  const x = map.get(id);
  if (!x) throw new Error(`Unknown ${what} ${id}`);
  x.pins++;
  try {
    return await fn(x);
  } finally {
    if (--x.pins === 0 && x.released) x.free();
  }
}

/** Forgets a photo or cut-out: freed now, or when the last request holding it ends. */
function release<T extends Held>(map: Map<string, T>, id: string) {
  const x = map.get(id);
  if (!x) return;
  map.delete(id);
  x.released = true;
  if (!x.pins) x.free();
}

const withPhoto = <R>(id: string, fn: (p: Photo) => Promise<R> | R) => holding(photos, id, 'photo', fn);
const withDetail = <R>(id: string, fn: (d: Detail) => Promise<R> | R) => holding(details, id, 'card cut-out', fn);

/** The other scripts' recognizers read one card at a time: their outputs are hundreds of MB on the GPU. */
const otherScripts = new Mutex();

/** A box's place on the cut-out, as shares of it (the trainer's: y the mean, x the leftmost, h left side's height). */
function boxGeo(p: [number, number][]) {
  return {
    y: p.reduce((s2, q) => s2 + q[1], 0) / 4 / CHECK_H,
    x: Math.min(...p.map((q) => q[0])) / CHECK_W,
    h: (p[3][1] - p[0][1]) / CHECK_H,
  };
}

const dropDetail = (id: string) => release(details, id);

function newDetail(card: Mat): Detail {
  const d: Detail = { card, crops: [], pins: 0, released: false, free: () => free(d.card, ...d.crops) };
  return d;
}

/** The cut-out's text boxes: found once (the requests asking meanwhile wait for the same run). */
function foundBoxes(c: CV, d: Detail): Promise<TextBox[]> {
  d.found ??= detectText(c, d.card).catch((e) => {
    d.found = undefined;
    throw e;
  });
  return d.found;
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

const featureBuffers = (f: Features): ArrayBuffer[] => Object.values(f.vectors).map((v) => v.buffer as ArrayBuffer);

/** Time spent on each request type, and calls (the developer page's 'stats', to see what sets the pace). */
let stats: Record<string, { ms: number; calls: number }> = {};
let statsSince = performance.now();
/** Each request's [type, start, end] (ms since the last reset), kept while asked (the 'stats' request's `timeline`). */
let timeline: [string, number, number][] | null = null;

type Handled<T extends EngineRequest['type']> = { result: EngineResults[T]; transfer?: Transferable[] };

/** The cards' flattened pictures and their vectors, upright and turned 180°, from a loaded photo (`full`). */
async function cardFeatures(req: Extract<EngineRequest, { type: 'cardFeatures' }>, full: Mat): Promise<Handled<'cardFeatures'>> {
  const c = needCv();
  const t0 = performance.now();
  const mats: Mat[] = [];
  try {
    // Each card upright and turned 180°: [card 1, card 1 turned, card 2, …].
    for (const quad of req.quads) {
      const card = warpCard(c, full, quad);
      const turned = new c.Mat();
      c.rotate(card, turned, c.ROTATE_180);
      mats.push(card, turned);
    }
    const feats = await featuresMany(c, mats, req.runs, req.variants, req.batch);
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

/** The benchmarks are the developer page's: development builds only (__DEV_TOOLS__, wxt.config.ts). */
const NO_DEV_TOOLS = 'Benchmarks are in development builds only';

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
      release(photos, req.photoId);
      const { width, height } = req.bitmap;
      const p: Photo = { full: bitmapToMat(c, req.bitmap), width, height, pins: 0, released: false, free: () => free(p.full) };
      photos.set(req.photoId, p);
      return { result: { width, height } };
    }
    case 'detect': {
      const c = needCv();
      const t0 = performance.now();
      return withPhoto(req.photoId, async (p) => {
        const cards: DetectedCard[] = (await runDetector(c, p.full, req.options.modelThreshold)).map((f) => ({ quad: f.quad, score: f.score, source: 'model' }));
        const result: EngineResults['detect'] = { width: p.width, height: p.height, cards, ms: performance.now() - t0 };
        return { result };
      });
    }
    case 'cardFeatures':
      return withPhoto(req.photoId, (p) => cardFeatures(req, p.full));
    case 'bench':
      if (!__DEV_TOOLS__) throw new Error(NO_DEV_TOOLS);
      return { result: await bench(req) };
    case 'visualWorkers': {
      (await pool)?.dispose();
      pool = req.count > 0 ? startPool(req.count) : Promise.resolve(null);
      return { result: { workers: (await pool)?.size ?? 0 } };
    }
    case 'stats': {
      const result = { since: Math.round(performance.now() - statsSince), byType: Object.fromEntries(Object.entries(stats).map(([k, v]) => [k, { ms: Math.round(v.ms), calls: v.calls }])), ort: ortStats(req.reset), timeline: timeline ?? undefined };
      if (req.reset) {
        stats = {};
        statsSince = performance.now();
        timeline = req.timeline ? [] : null;
      }
      return { result };
    }
    case 'benchText': {
      if (!__DEV_TOOLS__) throw new Error(NO_DEV_TOOLS);
      const o = { runs: req.runs, widths: req.widths ?? [480, 960], lines: req.lines ?? 10, model: req.model ?? 'latin', profile: req.profile };
      return { result: req.detailId ? await withDetail(req.detailId, (d) => benchText(needCv(), d.card, o)) : await benchText(needCv(), null, o) };
    }
    case 'benchShapes':
      if (!__DEV_TOOLS__) throw new Error(NO_DEV_TOOLS);
      return { result: await benchShapes(needCv(), req.model, req.shapes) };
    case 'benchMarks':
      if (!__DEV_TOOLS__) throw new Error(NO_DEV_TOOLS);
      return { result: await withDetail(req.detailId, (d) => benchMarks(needCv(), d.card, req.runs)) };
    case 'loadTextModel': {
      needCv();
      const t0 = performance.now();
      const backend = await loadTextModel(req.name, req.bytes, req.chars, req.prefer);
      return { result: { backend, ms: performance.now() - t0 } };
    }
    case 'cardDetail': {
      const c = needCv();
      const t0 = performance.now();
      const card = await withPhoto(req.photoId, (p) => warpCard(c, p.full, req.quad, CHECK_W, CHECK_H));
      dropDetail(req.detailId);
      details.set(req.detailId, newDetail(card));
      return { result: { ms: performance.now() - t0 } };
    }
    case 'findText': {
      const c = needCv();
      const t0 = performance.now();
      const boxes = await withDetail(req.detailId, (d) => foundBoxes(c, d));
      return { result: { boxes: boxes.map((b) => boxGeo(b.pts)), ms: performance.now() - t0 } };
    }
    case 'readText': {
      const c = needCv();
      const t0 = performance.now();
      const lines = await withDetail(req.detailId, async (d) => {
        if (!d.found) throw new Error('findText first');
        const boxes = await d.found;
        const crops = d.crops;
        const read = () => recognize(c, req.model, req.lines.map((i) => (crops[i] ??= cropBox(c, d.card, boxes[i].pts))));
        const reads = req.model === 'latin' ? await read() : await otherScripts.run(read);
        return req.lines.map((i, k) => ({ ...boxGeo(boxes[i].pts), text: reads[k].text, conf: reads[k].conf, ...(reads[k].chars.length === reads[k].text.length ? { chars: reads[k].chars } : {}) }));
      });
      return { result: { lines, ms: performance.now() - t0 } };
    }
    case 'readBottomAgain': {
      const c = needCv();
      const t0 = performance.now();
      const lines = await withDetail(req.detailId, (d) => readBottomAgain(c, d.card));
      return { result: { lines, ms: performance.now() - t0 } };
    }
    case 'checkPrint': {
      const c = needCv();
      const t0 = performance.now();
      const pics = req.pictures.map((b) => bitmapToMat(c, b));
      try {
        return await withDetail(req.detailId, async (d) => {
          const workers = await pool;
          let r: ReturnType<typeof visualCheck> | null = null;
          if (workers) r = await workers.check(c, d.card, pics, 0.08, req.keys).catch(() => null);
          // No workers (or they failed): the same check on this thread.
          r ??= visualCheck(c, d.card, pics);
          return { result: { ...r, ms: performance.now() - t0 } };
        });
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
      const r = await withDetail(req.detailId, (d) => readMarks(c, d.card));
      return { result: { ...r, ms: performance.now() - t0 } };
    }
    case 'releaseDetail': {
      if (req.detailId) dropDetail(req.detailId);
      else for (const id of [...details.keys()]) dropDetail(id);
      return { result: null };
    }
    case 'releasePhoto': {
      release(photos, req.photoId);
      return { result: null };
    }
  }
}

/**
 * Requests that run alone: they load, replace or time a model, or change what every run reads (benchText's profiling).
 * They wait for the requests under way (their downloads included) and hold the next ones; the others run side by side.
 */
const EXCLUSIVE = new Set<EngineRequest['type']>(['init', 'loadModel', 'loadDetector', 'loadTextModel', 'loadMarksModel', 'warmText', 'bench', 'benchText', 'benchShapes', 'benchMarks', 'visualWorkers']);
/** Requests that wait for nothing (the visual check runs on its workers, and uses no model). */
const ALONGSIDE = new Set<EngineRequest['type']>(['checkPrint', 'stats']);

/** Side by side or alone: a readers-writer gate, the exclusive requests in their order and before the requests after them. */
class Gate {
  private running = 0;
  private writer: Promise<void> | null = null;
  private idle: (() => void)[] = [];

  async shared<T>(fn: () => Promise<T>): Promise<T> {
    while (this.writer) await this.writer;
    this.running++;
    try {
      return await fn();
    } finally {
      if (--this.running === 0) this.idle.splice(0).forEach((r) => r());
    }
  }

  exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const before = this.writer ?? Promise.resolve();
    const run = before.then(async () => {
      while (this.running) await new Promise<void>((r) => this.idle.push(r));
      return fn();
    });
    const done = run.then(
      () => undefined,
      () => undefined,
    );
    this.writer = done;
    void done.then(() => {
      if (this.writer === done) this.writer = null;
    });
    return run;
  }
}
const gate = new Gate();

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
  if (ALONGSIDE.has(msg.request.type)) void work();
  else if (EXCLUSIVE.has(msg.request.type)) void gate.exclusive(work);
  else void gate.shared(work);
});

window.parent.postMessage({ channel: CHANNEL, hello: true }, '*');
