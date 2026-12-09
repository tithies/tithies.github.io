/**
 * A visual-check worker (started by the engine, in the sandbox): its own OpenCV.js, running one step of the print
 * check at a time (print-visual.ts): a picture's first step (cardOnto) or a pair's (comparePair). Pixels come and go
 * as plain arrays: RGBA pictures at the check's size, the photo's grey and correlation maps as floats.
 */
import { free, loadOpenCv, type CV, type Mat } from './opencv';
import { CHECK_H, CHECK_W, cardOnto, comparePairWith } from './print-visual';
import type { VisualReply, VisualRequest } from './visual-pool';

const ready = loadOpenCv();

function rgba(cv: CV, bytes: Uint8Array): Mat {
  const m = new cv.Mat(CHECK_H, CHECK_W, cv.CV_8UC4);
  m.data.set(bytes);
  return m;
}

function floats(cv: CV, values: Float32Array): Mat {
  const m = new cv.Mat(CHECK_H, CHECK_W, cv.CV_32F);
  m.data32F.set(values);
  return m;
}

self.onmessage = async (e: MessageEvent<VisualRequest>) => {
  const { id, task } = e.data;
  const post = (reply: VisualReply, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(reply, transfer);
  const mats: Mat[] = [];
  try {
    const { cv } = await ready;
    if (task.kind === 'hello') return post({ id, ok: true, result: null });
    if (task.kind === 'card') {
      const card = rgba(cv, task.card);
      const pic = rgba(cv, task.pic);
      mats.push(card, pic);
      const { photo, ncc } = cardOnto(cv, card, pic);
      mats.push(photo, ncc);
      const out = { photo: new Float32Array(photo.data32F), ncc: new Float32Array(ncc.data32F) };
      return post({ id, ok: true, result: out }, [out.photo.buffer, out.ncc.buffer]);
    }
    const picA = rgba(cv, task.picA);
    const picB = rgba(cv, task.picB);
    const photoA = floats(cv, task.photoA);
    const nccA = floats(cv, task.nccA);
    mats.push(picA, picB, photoA, nccA);
    return post({ id, ok: true, result: comparePairWith(cv, picA, picB, photoA, nccA, task.diff, task.known) });
  } catch (err) {
    post({ id, ok: false, error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) });
  } finally {
    free(...mats);
  }
};
