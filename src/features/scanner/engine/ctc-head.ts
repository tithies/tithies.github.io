/**
 * The text recognizers' greedy CTC decoding on the GPU (engine/text.ts): a tiny ONNX model run on a recognizer's
 * output while it is still on the GPU, giving each time step's best character (ArgMax) and its probability (ReduceMax)
 * over the alphabet. Only those come back to the CPU: [N, T] each instead of the [N, T, C] probabilities (about 165 MB a
 * call for the Chinese–Japanese recognizer's 18 385 characters, 107 MB for the Korean one's 11 947).
 *
 * The same result as the JavaScript decoding: onnxruntime's WebGPU ArgMax walks the classes in order and keeps the
 * first maximum (a strict `>`, select_last_index 0), as recognize() does, and the maximum is the same float.
 *
 * One head per recognizer, each with its own `keepdims`: onnxruntime-web 1.31's ArgMax and ReduceMax shaders write the
 * alphabet's size into their code but key their cache on the input's rank and their attributes only, so two heads with
 * the same attributes on two alphabets would share one shader (and one of them would read too few or too many classes).
 */

const utf8 = new TextEncoder();

/** A protobuf varint (non-negative only). */
function varint(n: number): number[] {
  const out: number[] = [];
  while (n > 0x7f) {
    out.push((n & 0x7f) | 0x80);
    n = Math.floor(n / 128);
  }
  out.push(n);
  return out;
}

const tag = (field: number, wire: 0 | 2) => varint((field << 3) | wire);
const int = (field: number, v: number) => [...tag(field, 0), ...varint(v)];
const sub = (field: number, body: number[]) => [...tag(field, 2), ...varint(body.length), ...body];
const str = (field: number, s: string) => sub(field, [...utf8.encode(s)]);

// ONNX's protobuf field numbers (onnx.proto3).
const FLOAT = 1;
const INT64 = 7;
const ATTR_INT = 2;
const ATTR_INTS = 7;

/** A tensor's type: element type and dimensions (a name for a free one, a number for a fixed one). */
function tensorType(elem: number, dims: (string | number)[]): number[] {
  const shape = dims.flatMap((d) => sub(1, typeof d === 'number' ? int(1, d) : str(2, d)));
  return sub(1, [...int(1, elem), ...sub(2, shape)]);
}
const valueInfo = (name: string, elem: number, dims: (string | number)[]) => [...str(1, name), ...sub(2, tensorType(elem, dims))];
const attrInt = (name: string, v: number) => [...str(1, name), ...int(3, v), ...int(20, ATTR_INT)];
const attrInts = (name: string, vs: number[]) => [...str(1, name), ...vs.flatMap((v) => int(8, v)), ...int(20, ATTR_INTS)];
const node = (op: string, input: string, output: string, attrs: number[][]) => [...str(1, input), ...str(2, output), ...str(3, output), ...str(4, op), ...attrs.flatMap((a) => sub(5, a))];

/**
 * The head's ONNX model: input `x` [n, t, c] float; outputs `i` (ArgMax over the last axis, int64) and `m` (ReduceMax,
 * float), [n, t] (keepDims 0) or [n, t, 1] (keepDims 1). Opset 13.
 */
export function ctcHeadModel(keepDims: 0 | 1): Uint8Array {
  const out = keepDims ? ['n', 't', 1] : ['n', 't'];
  const graph = [
    ...sub(1, node('ArgMax', 'x', 'i', [attrInt('axis', 2), attrInt('keepdims', keepDims), attrInt('select_last_index', 0)])),
    ...sub(1, node('ReduceMax', 'x', 'm', [attrInts('axes', [2]), attrInt('keepdims', keepDims)])),
    ...str(2, `ctc-head-${keepDims}`),
    ...sub(11, valueInfo('x', FLOAT, ['n', 't', 'c'])),
    ...sub(12, valueInfo('i', INT64, out)),
    ...sub(12, valueInfo('m', FLOAT, out)),
  ];
  const model = [...int(1, 7), ...str(2, 'tithies'), ...sub(7, graph), ...sub(8, [...str(1, ''), ...int(2, 13)])];
  return new Uint8Array(model);
}

/** Each row's best class (the first of the highest) and its probability, from rows × C probabilities. */
export function bestClasses(p: Float32Array, rows: number, C: number): { best: Int32Array; prob: Float32Array } {
  const best = new Int32Array(rows);
  const prob = new Float32Array(rows);
  for (let r = 0; r < rows; r++) {
    const o = r * C;
    let b = 0;
    let v = p[o];
    for (let c = 1; c < C; c++) {
      if (p[o + c] > v) {
        v = p[o + c];
        b = c;
      }
    }
    best[r] = b;
    prob[r] = v;
  }
  return { best, prob };
}

/**
 * Greedy CTC decoding of line `k` of a batch from each time step's best class and its probability (`best`, `prob`:
 * [lines × T], line-major): recognize()'s decoding (0 is the blank; a repeat counts once; classes past the alphabet are
 * dropped).
 */
export function decodeBest(best: ArrayLike<number | bigint>, prob: ArrayLike<number>, k: number, T: number, chars: readonly string[]): { text: string; conf: number; chars: number[] } {
  let text = '';
  const confs: number[] = [];
  let prev = -1;
  for (let s = 0; s < T; s++) {
    const b = Number(best[k * T + s]);
    if (b !== prev && b !== 0 && b < chars.length) {
      text += chars[b];
      confs.push(prob[k * T + s]);
    }
    prev = b;
  }
  return { text, conf: confs.length ? confs.reduce((a, b) => a + b, 0) / confs.length : 0, chars: confs.map((v) => Math.round(v * 1e4) / 1e4) };
}
