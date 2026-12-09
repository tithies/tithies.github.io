/**
 * A model input's pixel normalization as a table (engine/text.ts, features.ts, detector.ts, marks.ts): for each channel
 * and byte value, `norm(byte / 255, channel)` computed once, with the same float64 expression the loops computed per
 * pixel, and stored as the float32 the input tensor would have held. Reading the table gives every input the same bits.
 */
export function normTable(norm: (v: number, c: number) => number): Float32Array {
  const t = new Float32Array(3 * 256);
  for (let c = 0; c < 3; c++) for (let b = 0; b < 256; b++) t[c * 256 + b] = norm(b / 255, c);
  return t;
}
