/**
 * The visual print check on several threads (sandbox): a few workers (visual.worker.ts), each with its own OpenCV.js.
 * One check is n first steps (the cut-out aligned onto each picture) and n(n − 1)/2 pair steps, each pair started as
 * soon as its first picture's step is done; the steps are print-visual.ts's, so the result is the same as
 * visualCheck's on one thread. ECC (the alignments) is most of the time, and single-threaded in OpenCV.js.
 */
import VisualWorker from './visual.worker?worker&inline';
import { free, type CV, type Mat } from './opencv';
import { decide, pairsOf, toCheckSize, type VisualCheck } from './print-visual';

/** Pairs' alignments kept (the pictures' keys → the homography, or null), at most this many. */
const PAIRS_KEPT = 4000;

export type VisualTask =
  | { kind: 'hello' }
  /** A picture's first step: the cut-out (RGBA) aligned onto the picture (RGBA), both at the check's size. */
  | { kind: 'card'; card: Uint8Array; pic: Uint8Array }
  /** A pair's step: picture B onto picture A, with picture A's photo grey and correlation from its first step, and
   * picture B's alignment onto A when an earlier card had the same two pictures (`known`). */
  | { kind: 'pair'; picA: Uint8Array; picB: Uint8Array; photoA: Float32Array; nccA: Float32Array; diff: number; known?: number[] | null };

export interface VisualRequest {
  id: number;
  task: VisualTask;
}

export type VisualReply = { id: number; ok: true; result: unknown } | { id: number; ok: false; error: string };

type Job = { task: VisualTask; resolve: (v: unknown) => void; reject: (e: Error) => void };

/** Workers for this machine: most of its cores, leaving some for the page and the GPU work, at most 4. */
export const poolSize = () => Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 2));

export class VisualPool {
  private readonly idle: Worker[] = [];
  private readonly busy = new Map<Worker, Job>();
  private readonly queue: Job[] = [];
  private nextId = 1;
  private closed = false;
  /** Picture B's alignment onto picture A, by both pictures' keys ("A>B"): the same for every card showing them. */
  private readonly alignments = new Map<string, number[] | null>();
  /** Every worker started and answered (false when workers can't start here). */
  readonly ready: Promise<boolean>;

  constructor(size = poolSize()) {
    const workers: Worker[] = [];
    try {
      for (let i = 0; i < size; i++) workers.push(new VisualWorker());
    } catch {
      for (const w of workers) w.terminate();
      this.closed = true;
      this.ready = Promise.resolve(false);
      return;
    }
    for (const w of workers) {
      w.onmessage = (e: MessageEvent<VisualReply>) => this.done(w, e.data);
      w.onerror = (e) => this.failed(w, new Error(e.message || 'A visual-check worker failed'));
      this.idle.push(w);
    }
    this.ready = Promise.all(workers.map(() => this.run({ kind: 'hello' }))).then(
      () => true,
      () => {
        this.dispose();
        return false;
      },
    );
  }

  get size(): number {
    return this.idle.length + this.busy.size;
  }

  private run<T>(task: VisualTask): Promise<T> {
    if (this.closed) return Promise.reject(new Error('The visual-check workers are closed'));
    return new Promise<T>((resolve, reject) => {
      this.queue.push({ task, resolve: resolve as (v: unknown) => void, reject });
      this.pump();
    });
  }

  private pump() {
    while (this.idle.length && this.queue.length) {
      const w = this.idle.shift()!;
      const job = this.queue.shift()!;
      this.busy.set(w, job);
      const id = this.nextId++;
      // The pictures are shared by several steps: copied to the worker, not transferred.
      w.postMessage({ id, task: job.task } satisfies VisualRequest);
    }
  }

  private done(w: Worker, reply: VisualReply) {
    const job = this.busy.get(w);
    this.busy.delete(w);
    if (!this.closed) this.idle.push(w);
    if (job) {
      if (reply.ok) job.resolve(reply.result);
      else job.reject(new Error(reply.error));
    }
    this.pump();
  }

  private failed(w: Worker, err: Error) {
    const job = this.busy.get(w);
    this.busy.delete(w);
    w.terminate();
    job?.reject(err);
    if (!this.size) this.dispose(err);
    else this.pump();
  }

  /** Compares a card cut-out (RGBA, 672 × 936) with each candidate's picture (RGBA, any size): visualCheck's result.
   * `keys`: each picture's content key (its file's SHA-256), so a pair of pictures seen before skips its alignment. */
  async check(cv: CV, card: Mat, pictures: Mat[], diff = 0.08, keys?: readonly string[]): Promise<VisualCheck> {
    const pics = pictures.map((p) => {
      const m = toCheckSize(cv, p);
      try {
        return new Uint8Array(m.data as Uint8Array);
      } finally {
        free(m);
      }
    });
    const cardBytes = new Uint8Array(card.data as Uint8Array);
    const steps = pics.map((pic) => this.run<{ photo: Float32Array; ncc: Float32Array }>({ kind: 'card', card: cardBytes, pic }));
    const pairs = await Promise.all(
      pairsOf(pics.length).map(async ([i, j]) => {
        const s = await steps[i];
        const key = keys?.[i] && keys[j] ? `${keys[i]}>${keys[j]}` : null;
        const known = key ? this.alignments.get(key) : undefined;
        const { scores, alignment } = await this.run<{ scores: [number, number, number] | null; alignment: number[] | null }>({ kind: 'pair', picA: pics[i], picB: pics[j], photoA: s.photo, nccA: s.ncc, diff, ...(known !== undefined ? { known } : {}) });
        if (key && known === undefined) {
          this.alignments.set(key, alignment);
          if (this.alignments.size > PAIRS_KEPT) this.alignments.delete(this.alignments.keys().next().value!);
        }
        return scores ? [i, j, ...scores] : [i, j];
      }),
    );
    // Pictures with no pair (a single one) still wait for their first step, as on one thread.
    await Promise.all(steps);
    return decide(pics.length, pairs);
  }

  dispose(err: Error = new Error('The visual-check workers are closed')) {
    if (this.closed && !this.size) return;
    this.closed = true;
    for (const w of [...this.idle, ...this.busy.keys()]) w.terminate();
    for (const job of [...this.busy.values(), ...this.queue]) job.reject(err);
    this.idle.length = 0;
    this.busy.clear();
    this.queue.length = 0;
  }
}
