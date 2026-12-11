/**
 * The Scanner page's runtime, on the published files only (the developer page, ScannerPage, also runs dropped files):
 * the engine, the files downloaded once from Hugging Face (published.ts), the
 * detector and recognizer started from them, the every-print index, the OCR
 * models of the print and language check, and the updates (a new index alone downloads by itself and replaces the
 * open one between jobs; new models wait for the user's "Update").
 */
import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScannerEngine } from '../engine-client';
import { dropOldModelFiles } from '../model-cache';
import { printIndexNamer, openPrintIndex, type PrintIndex } from '../print-index';
import { bytesNeeded, checkLatest, downloadPublished, installedFiles, lastCheck, missingFiles, readFile, updateKind, type Installed, type LatestCheck } from '../published';
import type { Namer } from '../pipeline';
import { TextModels } from '../scanner-check';

export type ScannerState = 'starting' | 'needsFiles' | 'downloading' | 'loading' | 'ready' | 'failed';

export interface ScannerRuntime {
  state: ScannerState;
  error: string | null;
  engine: ScannerEngine | null;
  installed: Installed | null;
  latest: LatestCheck | null;
  /** Bytes still to download for the files (the first download, or a model update). */
  needed: number | null;
  /** Download progress. */
  progress: { done: number; total: number } | null;
  /** A newer version with new models: it waits for `getFiles`. */
  modelUpdate: boolean;
  /** A new index alone is downloading in the background. */
  indexUpdating: boolean;
  printIndex: PrintIndex | null;
  namer: Namer | null;
  textModels: TextModels | null;
  /** WebGPU or WASM (CPU), where the recognizer runs. */
  backend: 'webgpu' | 'wasm' | null;
  /** Downloads (or updates) the files, then starts their models. */
  getFiles: () => Promise<void>;
  checkNow: () => Promise<void>;
  /** Ready, in ms after the page opened. */
  readyIn: number | null;
}

/** The same install (read again from storage): kept as is, so what depends on it (the open index) stays. */
const sameInstall = (a: Installed | null, b: Installed | null) => !!a && !!b && a.commit === b.commit && a.installedAt === b.installedAt && a.manifest.created === b.manifest.created;

/** `idle`: no scan job is running (a new index is swapped in only then). */
export function useScanner(idle: boolean): ScannerRuntime {
  const [engine, setEngine] = useState<ScannerEngine | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [installed, setInstalled] = useState<Installed | null>(null);
  const [checkedInstall, setCheckedInstall] = useState(false);
  const [latest, setLatest] = useState<LatestCheck | null>(null);
  const [needed, setNeeded] = useState<number | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [backend, setBackend] = useState<'webgpu' | 'wasm' | null>(null);
  const [detectorOn, setDetectorOn] = useState(false);
  /** The running models' version (its manifest's recognizer hash): the index must be from the same. */
  const [modelsSha, setModelsSha] = useState<string | null>(null);
  const [printIndex, setPrintIndex] = useState<PrintIndex | null>(null);
  const [indexUpdating, setIndexUpdating] = useState(false);
  const [pendingInstall, setPendingInstall] = useState<Installed | null>(null);
  const [readyIn, setReadyIn] = useState<number | null>(null);
  const openedAt = useRef(performance.now());
  const updating = useRef(false);

  /** Starts the stored install's detector and recognizer (read from the stored install, which a download just wrote). */
  const startModels = useCallback(async (eng: ScannerEngine) => {
    setLoading(true);
    try {
      const inst = (await installedFiles()) ?? null;
      if (!inst) return;
      const [det, rec] = [await readFile(inst.manifest.files.detector), await readFile(inst.manifest.files.recognizer)];
      if (!det || !rec) throw new Error('Some of its files are missing');
      await eng.call({ type: 'loadDetector', bytes: det }, [det]);
      setDetectorOn(true);
      const r = await eng.call({ type: 'loadModel', bytes: rec }, [rec]);
      setBackend(r.backend);
      setModelsSha(inst.manifest.files.recognizer.sha256);
      setInstalled((cur) => (sameInstall(cur, inst) ? cur : inst));
    } finally {
      setLoading(false);
    }
  }, []);

  // The engine, started on open and closed on leave; the stored files' models started when they're all here.
  useEffect(() => {
    let cancelled = false;
    let started: ScannerEngine | null = null;
    ScannerEngine.start()
      .then(async ({ engine: eng }) => {
        started = eng;
        if (cancelled) return eng.dispose();
        setEngine(eng);
        // For the console while measuring (as on the developer page): await scannerEngine.call({ type: 'stats' }).
        (window as unknown as { scannerEngine?: ScannerEngine }).scannerEngine = eng;
        const inst = (await installedFiles()) ?? null;
        const complete = !!inst && !(await missingFiles(inst.manifest)).length;
        if (cancelled) return;
        setInstalled((cur) => (sameInstall(cur, inst) ? cur : inst));
        setCheckedInstall(true);
        if (complete) await startModels(eng);
      })
      .catch((e: Error) => {
        if (cancelled) return;
        console.error('Scanner: the engine did not start', e);
        setError('This browser couldn\'t run it.');
        setFailed(true);
      });
    void checkLatest().then((l) => !cancelled && setLatest(l));
    // The DINOv2 file the developer page once downloaded (no longer used).
    void dropOldModelFiles().catch(() => undefined);
    return () => {
      cancelled = true;
      started?.dispose();
    };
  }, [startModels]);

  // What a download would take: the newest version's files not stored yet (else the installed version's).
  const target = latest?.manifest ?? installed?.manifest ?? null;
  useEffect(() => {
    if (!target) return setNeeded(null);
    let cancelled = false;
    void bytesNeeded(target).then((b) => !cancelled && setNeeded(b));
    return () => {
      cancelled = true;
    };
  }, [target, installed]);

  const kind = updateKind(installed, latest);
  // Newer cards, or the same files moved to another repository: taken by themselves.
  const indexOnly = kind === 'cards' || kind === 'moved';
  const modelUpdate = kind === 'version';

  // A check made elsewhere (Settings' "Check for update", another tab) reaches a Scanner already open: newer cards
  // download by themselves, a new version shows its Update.
  const storedCheck = useLiveQuery(() => lastCheck(), []);
  useEffect(() => {
    if (storedCheck) setLatest((cur) => (!cur || storedCheck.at > cur.at ? storedCheck : cur));
  }, [storedCheck]);

  const getFiles = useCallback(async () => {
    const l = latest?.manifest && latest.commit ? latest : await checkLatest({ force: true });
    setLatest(l);
    if (!l.manifest || !l.commit || !engine) {
      if (l.error) console.error('Scanner: the published files could not be checked', l.error);
      setError(l.error ? "The Scanner can't be downloaded right now: check the connection and try again." : "The Scanner isn't available right now: try again later.");
      return;
    }
    setError(null);
    setProgress({ done: 0, total: 1 });
    try {
      await downloadPublished(l.manifest, l.commit, { onProgress: (done, total) => setProgress({ done, total }) });
      await startModels(engine);
    } catch (e) {
      console.error('Scanner: the download failed', e);
      setError('The download stopped before the end: try again.');
    } finally {
      setProgress(null);
    }
  }, [latest, engine, startModels]);

  const checkNow = useCallback(async () => {
    const l = await checkLatest({ force: true });
    setLatest(l);
    if (l.error) console.error('Scanner: the update check failed', l.error);
    setError(l.error ? "Couldn't check for a new version: try again later." : null);
  }, []);

  // The installed every-print index: its prints here, its vectors in the search worker.
  useEffect(() => {
    if (!installed) return;
    let cancelled = false;
    let opened: PrintIndex | null = null;
    openPrintIndex(installed).then(
      (idx) => {
        opened = idx;
        if (cancelled) idx?.client.dispose();
        else setPrintIndex(idx);
      },
      (e: Error) => {
        if (cancelled) return;
        console.error('Scanner: the card index did not open', e);
        setError("The Scanner couldn't open its card list: reload the page to try again.");
      },
    );
    return () => {
      cancelled = true;
      opened?.client.dispose();
      setPrintIndex(null);
    };
  }, [installed]);

  // A new index alone (the daily refresh) downloads in the background, and replaces the open one between jobs.
  useEffect(() => {
    if (updating.current || !indexOnly || !latest?.manifest || !latest.commit) return;
    updating.current = true;
    setIndexUpdating(true);
    downloadPublished(latest.manifest, latest.commit)
      .then(async () => setPendingInstall((await installedFiles()) ?? null))
      .catch((e: Error) => {
        console.error('Scanner: the index update failed', e);
        setError("The newest cards couldn't be added: the Scanner tries again next time it opens.");
      })
      .finally(() => {
        updating.current = false;
        setIndexUpdating(false);
      });
  }, [indexOnly, latest]);
  useEffect(() => {
    if (pendingInstall && idle) {
      setInstalled(pendingInstall);
      setPendingInstall(null);
    }
  }, [pendingInstall, idle]);

  // The index goes with the running recognizer (the one that made its vectors).
  const fits = !!printIndex && !!modelsSha && printIndex.installed.manifest.files.recognizer.sha256 === modelsSha;
  const namer = useMemo(() => (printIndex && fits ? printIndexNamer(printIndex) : null), [printIndex, fits]);
  const textModels = useMemo(() => (engine && installed ? new TextModels(engine, installed) : null), [engine, installed]);

  const ready = !!engine && detectorOn && !!backend && !!namer;
  useEffect(() => {
    if (ready && readyIn === null) setReadyIn(performance.now() - openedAt.current);
  }, [ready, readyIn]);

  const state: ScannerState = failed
    ? 'failed'
    : !engine || !checkedInstall
      ? 'starting'
      : progress
        ? 'downloading'
        : ready
          ? 'ready'
          : loading || (installed && !needed)
            ? 'loading'
            : 'needsFiles';

  return { state, error, engine, installed, latest, needed, progress, modelUpdate, indexUpdating, printIndex, namer, textModels, backend, getFiles, checkNow, readyIn };
}
