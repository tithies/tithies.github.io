import { bestClasses, ctcHeadModel, decodeBest } from '@/features/scanner/engine/ctc-head';

// onnxruntime-web's Node build (its browser bundle, which the test would resolve to, waits for a worker forever here).
const ORT_NODE = '../node_modules/onnxruntime-web/dist/ort.node.min.mjs';
const loadOrt = (): Promise<typeof import('onnxruntime-web')> => import(/* @vite-ignore */ ORT_NODE);

// The text recognizers' decoding (engine/text.ts recognize) as it was before the GPU head: argmax and its probability
// read in the loop, the repeats and blanks dropped. The head and bestClasses must give exactly this.
function referenceDecode(p: Float32Array, k: number, T: number, C: number, chars: readonly string[]) {
  let text = '';
  const confs: number[] = [];
  let prev = -1;
  for (let s = 0; s < T; s++) {
    const o = (k * T + s) * C;
    let best = 0;
    for (let c = 1; c < C; c++) if (p[o + c] > p[o + best]) best = c;
    if (best !== prev && best !== 0 && best < chars.length) {
      text += chars[best];
      confs.push(p[o + best]);
    }
    prev = best;
  }
  return { text, conf: confs.length ? confs.reduce((a, b) => a + b, 0) / confs.length : 0, chars: confs.map((v) => Math.round(v * 1e4) / 1e4) };
}

/** Probabilities with ties at the top (the first must win), repeated steps and blanks, like a recognizer's output. */
function probs(N: number, T: number, C: number, seed = 7) {
  let x = seed;
  const rand = () => ((x = (x * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const p = new Float32Array(N * T * C);
  for (let r = 0; r < N * T; r++) {
    for (let c = 0; c < C; c++) p[r * C + c] = rand() * 0.01;
    const top = Math.floor(rand() * C);
    p[r * C + top] = 0.6 + rand() * 0.3;
    // Every third step: a tie with a later class; every fifth: the blank wins; every seventh: the step before's again.
    if (r % 3 === 0) p[r * C + Math.min(C - 1, top + 2)] = p[r * C + top];
    if (r % 5 === 0) p[r * C] = 0.99;
    if (r % 7 === 0 && r > 0) p.copyWithin(r * C, (r - 1) * C, r * C);
  }
  return p;
}

describe('the text recognizers’ decoding', () => {
  const N = 3;
  const T = 40;
  const C = 23;
  const chars = ['', ...'abcdefghijklmnopqrstu', ' '];

  it('bestClasses decodes exactly as the loop did', () => {
    const p = probs(N, T, C);
    const { best, prob } = bestClasses(p, N * T, C);
    for (let k = 0; k < N; k++) expect(decodeBest(best, prob, k, T, chars)).toEqual(referenceDecode(p, k, T, C, chars));
  });

  it('classes past the alphabet are dropped, as before', () => {
    const p = probs(2, T, C, 11);
    const short = chars.slice(0, 15);
    const { best, prob } = bestClasses(p, 2 * T, C);
    for (let k = 0; k < 2; k++) expect(decodeBest(best, prob, k, T, short)).toEqual(referenceDecode(p, k, T, C, short));
  });

  for (const keep of [0, 1] as const) {
    it(`the ONNX head (keepdims ${keep}) gives the first highest class and its probability`, async () => {
      const ort = await loadOrt();
      ort.env.wasm.numThreads = 1;
      const s = await ort.InferenceSession.create(ctcHeadModel(keep), { executionProviders: ['wasm'] });
      try {
        const p = probs(N, T, C, 3 + keep);
        const out = await s.run({ x: new ort.Tensor('float32', p, [N, T, C]) });
        expect(out.i.dims).toEqual(keep ? [N, T, 1] : [N, T]);
        expect(out.m.dims).toEqual(keep ? [N, T, 1] : [N, T]);
        const ref = bestClasses(p, N * T, C);
        expect([...(out.i.data as BigInt64Array)].map(Number)).toEqual([...ref.best]);
        expect([...(out.m.data as Float32Array)]).toEqual([...ref.prob]);
        for (let k = 0; k < N; k++) expect(decodeBest(out.i.data as BigInt64Array, out.m.data as Float32Array, k, T, chars)).toEqual(referenceDecode(p, k, T, C, chars));
      } finally {
        await s.release();
      }
    });
  }
});
