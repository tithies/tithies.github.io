/**
 * The onnxruntime-web build the engine runs (sandbox), in one place for the detector, the recognizer and the OCR
 * models: the JSEP WebGPU build. Its WebAssembly is sent by the page (engine-client.ts imports the file that goes with
 * it). The native WebGPU build ('onnxruntime-web/webgpu' and its asyncify WebAssembly) gave the same results here, and
 * was not faster on the test machine's GPU (2026-11-30, SCANNER_DEV.md §6).
 *
 * The engine takes several requests at once (scanner.sandbox/main.ts), but onnxruntime's WebAssembly runs one call at a
 * time (its async steps go through Asyncify, which isn't reentrant): every run goes through `runOrt`, under one lock.
 * On WebGPU a run leaves its outputs on the GPU (`GPU_OUTPUTS` at session creation) and starts their downloads before
 * the lock is let go, so the next request's run is queued on the GPU while this one's results come back: the GPU no
 * longer waits for each read-back and each request's own work on the CPU. Same kernels, same inputs: same results.
 */
import * as ort from 'onnxruntime-web';

export * from 'onnxruntime-web';

/** An async lock: one holder at a time, in the order asked. */
export class Mutex {
  private tail: Promise<void> = Promise.resolve();

  async run<T>(fn: () => Promise<T> | T): Promise<T> {
    const before = this.tail;
    let release!: () => void;
    this.tail = new Promise<void>((r) => (release = r));
    await before;
    try {
      return await fn();
    } finally {
      release();
    }
  }
}

const lock = new Mutex();

/** A call into onnxruntime's WebAssembly (a session created or released, a tensor disposed), under the run lock. */
export const withOrt = <T>(fn: () => Promise<T> | T): Promise<T> => lock.run(fn);

/** Session options for an execution provider: on WebGPU, outputs stay on the GPU until runOrt downloads them. */
export const GPU_OUTPUTS = (ep: 'webgpu' | 'wasm'): Pick<ort.InferenceSession.SessionOptions, 'preferredOutputLocation'> => (ep === 'webgpu' ? { preferredOutputLocation: 'gpu-buffer' } : {});

/** A run's output, on the CPU. */
export interface Output {
  data: ort.Tensor['data'];
  dims: readonly number[];
}

/** Per model: runs, time holding the lock (the run's dispatch, and any read-back inside it), time waiting for the
 * outputs after it, and the first run of each input shape (on WebGPU, a new shape compiles shaders). */
export interface OrtStats {
  runs: number;
  heldMs: number;
  waitMs: number;
  newShapes: number;
  newShapeMs: number;
}
let stats: Record<string, OrtStats> = {};
const shapesSeen = new Set<string>();

/** The runs' times since the last reset (the engine's `stats` request). */
export function ortStats(reset = false): Record<string, OrtStats> {
  const out = Object.fromEntries(Object.entries(stats).map(([k, v]) => [k, { ...v, heldMs: Math.round(v.heldMs), waitMs: Math.round(v.waitMs), newShapeMs: Math.round(v.newShapeMs) }]));
  if (reset) stats = {};
  return out;
}

/**
 * Runs a session (read under the lock: `session()` may change with a model loaded again) and returns the outputs
 * fetched (all by default), on the CPU. GPU outputs: their downloads start under the lock, right behind the run's own
 * work on the GPU (a download submits its copy at once), and are awaited after it; the tensors are disposed under the
 * lock again (disposing calls into the WebAssembly). `then`: a second run on the first one's outputs, still on the GPU
 * (under the lock); its outputs are returned instead.
 */
export async function runOrt(
  model: string,
  session: () => ort.InferenceSession,
  feeds: Record<string, ort.Tensor>,
  fetches?: readonly string[],
  then?: (out: Record<string, ort.Tensor>) => Promise<Record<string, ort.Tensor>>,
): Promise<Record<string, Output>> {
  const key = `${model} ${Object.values(feeds).map((t) => t.dims.join('x')).join(' ')}`;
  const st = (stats[model] ??= { runs: 0, heldMs: 0, waitMs: 0, newShapes: 0, newShapeMs: 0 });
  let tensors: ort.Tensor[] = [];
  try {
    const started = await lock.run(async () => {
      const t0 = performance.now();
      const s = session();
      const first = fetches ? await s.run(feeds, fetches) : await s.run(feeds);
      tensors = Object.values(first);
      const out = then ? await then(first) : first;
      const names = Object.keys(out);
      const last = names.map((n) => out[n]);
      if (then) tensors.push(...last);
      // A GPU output's download starts now (its copy and the pending work submitted); a CPU one is there already.
      const datas = last.map((t) => (t.location === 'gpu-buffer' ? t.getData() : Promise.resolve(t.data)));
      const held = performance.now() - t0;
      st.runs++;
      st.heldMs += held;
      if (!shapesSeen.has(key)) {
        shapesSeen.add(key);
        st.newShapes++;
        st.newShapeMs += held;
      }
      return { names, datas, dims: last.map((t) => t.dims) };
    });
    const t1 = performance.now();
    // Every download settled before any tensor is disposed (dispose throws while one downloads).
    const settled = await Promise.allSettled(started.datas);
    st.waitMs += performance.now() - t1;
    const failed = settled.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (failed) throw failed.reason;
    return Object.fromEntries(started.names.map((n, i) => [n, { data: (settled[i] as PromiseFulfilledResult<ort.Tensor['data']>).value, dims: started.dims[i] }]));
  } finally {
    for (const t of Object.values(feeds)) t.dispose();
    const done = tensors;
    if (done.length) await lock.run(() => done.forEach((t) => t.dispose()));
  }
}
