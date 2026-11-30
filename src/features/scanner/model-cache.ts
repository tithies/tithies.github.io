/**
 * Model files dropped on the developer page, kept in Cache Storage (`tithies-scanner-models`, where published.ts also
 * keeps the published files under their SHA-256), so later visits load them from disk.
 */

export const MODEL_CACHE = 'tithies-scanner-models';

/** DINOv2-small as the developer page once downloaded it (removed 2026-11-30): its cached copy is deleted. */
const OLD_DINO_URL = 'https://huggingface.co/Xenova/dinov2-small/resolve/c2bb04a51fab207c420665f1946016107bffc701/onnx/model.onnx';

export async function dropOldModelFiles(): Promise<void> {
  if (typeof caches === 'undefined') return;
  await (await caches.open(MODEL_CACHE)).delete(OLD_DINO_URL);
}

/** Where a card detector file dropped on the page is kept (a made-up URL: Cache Storage keys are requests). */
export const DETECTOR_KEY = 'https://tithies.local/scanner/card-detector.onnx';

/** The card detector dropped on the page earlier, if any. */
export async function cachedDetector(): Promise<ArrayBuffer | null> {
  const hit = await (await caches.open(MODEL_CACHE)).match(DETECTOR_KEY);
  return hit ? hit.arrayBuffer() : null;
}

export async function cacheDetector(bytes: ArrayBuffer): Promise<void> {
  await (await caches.open(MODEL_CACHE)).put(DETECTOR_KEY, new Response(bytes.slice(0), { headers: { 'content-type': 'application/octet-stream' } }));
}

/** Where a tuned recognition model dropped on the page is kept (export_recog.py in the tithies-scanner-trainer repo). */
export const RECOGNIZER_KEY = 'https://tithies.local/scanner/card-recognizer.onnx';

export async function cachedRecognizer(): Promise<ArrayBuffer | null> {
  const hit = await (await caches.open(MODEL_CACHE)).match(RECOGNIZER_KEY);
  return hit ? hit.arrayBuffer() : null;
}

export async function cacheRecognizer(bytes: ArrayBuffer): Promise<void> {
  await (await caches.open(MODEL_CACHE)).put(RECOGNIZER_KEY, new Response(bytes.slice(0), { headers: { 'content-type': 'application/octet-stream' } }));
}

/** Removes every cached model file. */
export async function clearModelCache(): Promise<void> {
  await caches.delete(MODEL_CACHE);
}
