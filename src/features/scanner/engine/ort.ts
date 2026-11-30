/**
 * The onnxruntime-web build the engine runs (sandbox), in one place for the detector, the recognizer and the OCR
 * models: the JSEP WebGPU build. Its WebAssembly is sent by the page (engine-client.ts imports the file that goes with
 * it). The native WebGPU build ('onnxruntime-web/webgpu' and its asyncify WebAssembly) gave the same results here, and
 * was not faster on the test machine's GPU (2026-11-30, SCANNER_DEV.md §6).
 */
export * from 'onnxruntime-web';
