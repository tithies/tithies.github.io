import { Alert, Button, Card, Center, Group, Kbd, Loader, Modal, Progress, Stack, Text, Title, Tooltip, type ButtonProps, type KbdProps } from '@mantine/core';
import { IconArrowRight, IconCamera, IconDragDrop, IconPhotoPlus, IconRefresh } from '@tabler/icons-react';
import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCurrentAccount } from '@/lib/accounts/AccountProvider';
import { useRecentExports } from '@/lib/export/client';
import { ExportDialog } from '@/lib/export/ui/ExportDialog';
import type { ExportItem } from '@/lib/export/types';
import { ExportProgressModal, RecentExportsModal } from '@/lib/export/ui/ExportProgress';
import { longDate } from '@/lib/format';
import { JobProgress } from '@/lib/ui/JobProgress';
import { siteOf } from '@/lib/sites/registry';
import { quadIoU, type Quad } from '../geometry';
import type { ScannerEngine } from '../engine-client';
import { checkPhotos, disposePhoto, findCards, loadPhoto, nameQuads, scanPhoto, ScanStopped, type CardMatch, type FoundPhoto } from '../pipeline';
import type { IndexPrint } from '../index-file';
import { ClosedError } from '../protocol';
import { CHECKED_METHOD, checkCard, type CardCheck } from '../scanner-check';
import { ALL_NEW, cardStatus, isChosen, langPrintOf, langPrintWanted, moxfieldIdsToFind, toExportItems, withLangPrint, type ExportChoice } from '../scan-export';
import { findLangPrint, findMoxfieldCards } from '../lang-prints';
import { setScanActivity, SCANNER_LOCK } from '../scan-activity';
import { thumbKey } from '../scan-pictures';
import { photoSummary, scanCounts, scanProgress, type RunBase, type ScanProgress } from '../scan-progress';
import { needsRefind, nextJob, PICTURES_RETRY_MS, setMarksRecheck, shouldYield, takesNewOutline, type ScanJob } from '../scan-queue';
import {
  addSessionPhotos,
  clearScannerSession,
  cropBlob,
  deleteSessionCard,
  failSessionPhoto,
  keepUnchanged,
  keptAsIs,
  markSessionSent,
  missedPictures,
  nameSessionPhoto,
  photoFile,
  photoThumb,
  prunePictures,
  putSessionCard,
  refindSessionPhoto,
  removeSessionPhoto,
  retrySessionPhoto,
  retrySessionPictures,
  saveSessionThumb,
  sessionPhotos,
  sessionPictures,
  updateSessionCard,
  type Refound,
  type StoredCard,
  type StoredPhoto,
} from '../scan-session';
import { PicturesContext, usePicture, usePictures } from './pictures';
import { PhotoStrip, plural } from './PhotoStrip';
import { PASTE_MOD, usePhotoDrop } from './photo-drop';
import { canConfirm, CONFIRM_KEY, confirmPick, cutKey } from './ScanCardParts';
import { ScanHeader } from './ScanHeader';
import { ScanExportChoice } from './ScanExportChoice';
import { ScanPrintPicker } from './ScanPrintPicker';
import { ScanWatch } from './ScanWatch';
import { ShownPhoto, type ShownPhotoActions } from './ShownPhoto';
import { useScanner, type ScannerRuntime } from './useScanner';

const mb = (b: number) => `${Math.max(1, Math.round(b / 1e6))} MB`;
/** The check's text lines are not kept. */
const withoutLines = ({ lines: _, again: _a, ...rest }: CardCheck): Omit<CardCheck, 'lines' | 'again'> => rest;
const sameQuad = (a: Quad, b: Quad) => a.every((p, i) => p.x === b[i].x && p.y === b[i].y);

type RunningJob = ScanJob & { done: number; total: number };

/**
 * Whether this tab runs the Scanner: one tab at a time (they'd share the session's queue, and each would load the
 * models). Another tab watches the scan (ScanWatch), and takes over when the first one closes. Null while asking.
 */
function useSingleTab(name: string): boolean | null {
  const [mine, setMine] = useState<boolean | null>(null);
  useEffect(() => {
    if (!navigator.locks) return setMine(true);
    const stop = new AbortController();
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    const hold = async () => {
      setMine(true);
      await held;
    };
    void navigator.locks
      .request(name, { ifAvailable: true }, async (lock) => {
        if (lock) return hold();
        setMine(false);
        await navigator.locks.request(name, { signal: stop.signal }, hold).catch(() => undefined);
      })
      .catch(() => setMine(true));
    return () => {
      release();
      stop.abort();
    };
  }, [name]);
  return mine;
}

/** How long the Scanner stays loaded once its work is done while another page is shown (then it frees the GPU). */
const IDLE_AWAY_MS = 60_000;

export interface ScanPageProps {
  /** Shown (the Scanner's page is open), or kept running behind another dashboard page (Layout.tsx). */
  visible?: boolean;
  /** Nothing left to do for a while, and another page is shown: the dashboard may close the Scanner. */
  onIdleAway?: () => void;
}

/** Calls `onIdleAway` once `idle` has held for IDLE_AWAY_MS while the page is hidden. */
function useIdleAway(visible: boolean, idle: boolean, onIdleAway?: () => void) {
  useEffect(() => {
    if (visible || !idle || !onIdleAway) return;
    const t = setTimeout(onIdleAway, IDLE_AWAY_MS);
    return () => clearTimeout(t);
  }, [visible, idle, onIdleAway]);
}

/** The step running, and where it is: "Finding the cards · photo 2 of 5". */
function progressText(p: ScanProgress, photoName: string | undefined): string {
  if (p.step === 1) return `Finding the cards · photo ${p.photo.at} of ${p.photo.of}${photoName ? ` (${photoName})` : ''}`;
  return `Reading prints and languages · photo ${p.photo.at} of ${p.photo.of}${p.card ? ` · card ${p.card.at} of ${p.card.of}` : ''}`;
}

/** The whole page, its content centred (the dashboard has no header: the page's padding above and below). */
const WHOLE_PAGE = 'calc(100dvh - 2 * var(--mantine-spacing-md))';
/** The drop panel before the first photo: a large place to drop them. */
const EMPTY_PANEL_HEIGHT = 'max(300px, 45dvh)';

/** After the last thumbnail: photos can be added at any time. */
const DROP_MORE = (
  <Group gap={6} wrap="nowrap" c="dimmed">
    <IconDragDrop size={16} stroke={1.5} />
    <Text size="xs">
      Drop more photos here, or paste them with <PasteKeys size="xs" />
    </Text>
  </Group>
);

const NO_ITEMS: ExportItem[] = [];

/** "Add photos": picks several at once. */
function AddPhotosButton({ size, variant, onFiles }: Pick<ButtonProps, 'size' | 'variant'> & { onFiles: (files: File[]) => void }) {
  return (
    <Button component="label" size={size} variant={variant} leftSection={<IconPhotoPlus size={size === 'xs' ? 14 : 18} />}>
      Add photos
      <input
        type="file"
        multiple
        accept="image/*"
        hidden
        onChange={(e) => {
          onFiles([...(e.currentTarget.files ?? [])]);
          // The same photo can be picked again (after removing it).
          e.currentTarget.value = '';
        }}
      />
    </Button>
  );
}

/** The paste keys: Ctrl + V (⌘ + V on a Mac). */
function PasteKeys({ size }: Pick<KbdProps, 'size'>) {
  return (
    <>
      <Kbd size={size}>{PASTE_MOD}</Kbd> + <Kbd size={size}>V</Kbd>
    </>
  );
}

/**
 * The Scanner until it's ready, on the whole page: getting ready, its one-time download, or what went wrong. No
 * technical words here: the user sees "the Scanner", never its parts.
 */
function ScannerSetup({ rt, error }: { rt: ScannerRuntime; error: string | null }) {
  const problem = rt.state === 'failed' ? null : (error ?? rt.error);
  let body;
  if (rt.state === 'needsFiles')
    body = (
      <>
        <IconCamera size={48} stroke={1.4} color="var(--mantine-color-dimmed)" />
        <Title order={3}>Get the Scanner</Title>
        <Text c="dimmed" ta="center" maw={440}>
          Add cards from photos of them. The Scanner needs a one-time download{rt.needed ? ` of about ${mb(rt.needed)}` : ''}, kept in this browser. Your photos never leave it.
        </Text>
        <Button size="md" leftSection={<IconPhotoPlus size={18} />} onClick={() => void rt.getFiles()}>
          Get the Scanner
        </Button>
      </>
    );
  else if (rt.state === 'downloading' && rt.progress)
    body = (
      <>
        <Text fw={500}>Downloading the Scanner…</Text>
        <Progress w={340} value={(100 * rt.progress.done) / Math.max(1, rt.progress.total)} animated />
        <Text size="sm" c="dimmed">
          {mb(rt.progress.done)} of {mb(rt.progress.total)}
        </Text>
      </>
    );
  else if (rt.state === 'failed')
    body = (
      <>
        <Title order={3}>The Scanner couldn't start</Title>
        <Text c="dimmed" ta="center" maw={440}>
          {rt.error ?? 'Something went wrong while it was getting ready.'} Reload the page to try again.
        </Text>
        <Button variant="light" leftSection={<IconRefresh size={16} />} onClick={() => location.reload()}>
          Reload
        </Button>
      </>
    );
  else
    body = (
      <>
        <Loader size="lg" />
        <Text c="dimmed">Getting the Scanner ready…</Text>
      </>
    );
  return (
    <Center mih={WHOLE_PAGE}>
      <Stack align="center" gap="md">
        {body}
        {problem && (
          <Alert color="red" maw={480}>
            {problem}
          </Alert>
        )}
      </Stack>
    </Center>
  );
}

/**
 * Collection → Scanner: photos of cards in, one row per card found, the user's corrections, then the cards added to the
 * account's collection or a binder (lib/export). Every photo is found and named first, then each card's print and
 * language are checked (scan-queue.ts). The session is kept in IndexedDB until "Clear scan" (scan-session.ts). The
 * dashboard keeps this page running behind its other pages until its work is done (`visible`, `onIdleAway`).
 */
/** A print field (marks, year) by id and face, or undefined when the prints file has none (published before it). */
function printField(prints: readonly IndexPrint[] | undefined, field: 'marks' | 'year'): ((h: CardMatch) => number | undefined) | undefined {
  if (!prints?.some((p) => p[field] !== undefined)) return undefined;
  const byKey = new Map(prints.map((p) => [`${p.scryfallId}${p.back ? '~back' : ''}`, p[field]]));
  return (h: CardMatch) => byKey.get(`${h.scryfallId}${h.back ? '~back' : ''}`);
}

export function ScanPage({ visible = true, onIdleAway }: ScanPageProps) {
  const mine = useSingleTab(SCANNER_LOCK);
  useIdleAway(visible, mine === false, onIdleAway);
  if (mine === null)
    return visible ? (
      <Center mih={WHOLE_PAGE}>
        <Loader size="lg" />
      </Center>
    ) : null;
  // Another tab runs the Scanner: this one shows its scan as it goes.
  if (!mine) return <ScanWatch visible={visible} />;
  return <ScanSession visible={visible} onIdleAway={onIdleAway} />;
}

function ScanSession({ visible = true, onIdleAway }: ScanPageProps) {
  const [photos, setPhotos] = useState<StoredPhoto[] | null>(null);
  const photosRef = useRef<StoredPhoto[]>([]);
  photosRef.current = photos ?? [];
  const [job, setJob] = useState<RunningJob | null>(null);
  const rt = useScanner(!job);
  /** Bumped when the page goes or the scan is cleared: the work started before stops, and its results are dropped. */
  const gen = useRef(0);
  useEffect(
    () => () => {
      gen.current++;
    },
    [],
  );
  // The settings the page no longer has: the check switch (2026-11-27), then the "All in <language>" selector
  // (2026-11-30): every card is read now; and a "compact" switch of an earlier build (Settings listed its raw key).
  useEffect(() => {
    try {
      localStorage.removeItem('tithies:scanner:check');
      localStorage.removeItem('tithies:scanner:cards');
      localStorage.removeItem('tithies:scanner:compact');
    } catch {
      // Storage refused: nothing to clean.
    }
  }, []);
  const [shownId, setShownId] = useState<string | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [picking, setPicking] = useState<number | null>(null);
  const [editing, setEditing] = useState(0);
  /** Cards being named again (photo id:number). */
  const [renaming, setRenaming] = useState<ReadonlySet<string>>(new Set());
  /** Their new outlines (photo id:number), drawn at once while they're named again. */
  const [moved, setMoved] = useState<ReadonlyMap<string, Quad>>(new Map());
  /** Each card's last outline being named (photo id:number → its token, from outlineSeq): an older one is dropped. */
  const latestOutline = useRef(new Map<string, number>());
  const outlineSeq = useRef(0);
  const [error, setError] = useState<string | null>(null);
  const pictures = usePictures(photos);
  const { account } = useCurrentAccount();
  const site = siteOf(account?.type ?? 'moxfield');
  const canExport = site.capabilities.exportTo.collection || site.capabilities.exportTo.binders;
  const [exporting, setExporting] = useState(false);
  const recentExports = useRecentExports(null, 10, 'Scanner');
  const [pickingExport, setPickingExport] = useState(false);
  const [viewedExport, setViewedExport] = useState<number | null>(null);

  useEffect(() => {
    sessionPhotos()
      .then((ps) => {
        setPhotos(ps);
        setShownId((id) => id ?? ps[0]?.id ?? null);
        // Pictures no photo or card has any more (none, but for an interrupted change): deleted.
        void prunePictures().catch((e) => console.error('Scanner: tidying the scan’s pictures', e));
      })
      .catch((e) => {
        console.error('Scanner: opening the scan', e);
        setError('The scan couldn’t be opened: reload the page.');
      });
  }, []);

  /**
   * A photo as saved: replaced in the page's list, its unchanged cards kept as they were (only what changed draws again).
   * The work's results (cards named, read, thumbnails) come through startTransition: drawn when the page has time, so pointing,
   * clicking and the user's own changes (shown at once) never wait for them.
   */
  const show = useCallback((p: StoredPhoto | null) => {
    if (p) setPhotos((ps) => ps?.map((x) => (x.id === p.id ? keepUnchanged(x, p) : x)) ?? null);
  }, []);

  // Each photo's small thumbnail for the strip, made once, one at a time (the photos added, and once those of a scan
  // made before thumbnails). One that fails isn't tried again during this visit.
  const thumbs = useRef({ busy: false, tried: new Set<string>() });
  const [thumbTurn, setThumbTurn] = useState(0);
  useEffect(() => {
    const t = thumbs.current;
    const p = t.busy ? undefined : photos?.find((x) => !x.thumb && !t.tried.has(x.id));
    if (!p) return;
    t.busy = true;
    t.tried.add(p.id);
    const my = gen.current;
    void (async () => {
      try {
        const file = await photoFile(p.id);
        if (!file || gen.current !== my) return;
        const blob = await photoThumb(file);
        const saved = gen.current === my ? await saveSessionThumb(p.id, blob) : null;
        if (saved && gen.current === my) {
          pictures.put(thumbKey(p.id), blob);
          startTransition(() => show(saved));
        }
      } catch (e) {
        console.error('Scanner: making a photo’s thumbnail', e);
      } finally {
        t.busy = false;
        setThumbTurn((k) => k + 1);
      }
    })();
  }, [photos, thumbTurn, pictures, show]);
  const editCard = useCallback((photoId: string, n: number, change: (c: StoredCard) => StoredCard) => void updateSessionCard(photoId, n, change).then(show), [show]);
  /** A card deleted (not a card, or found twice): gone from the photo and the list, its number not given again. */
  const deleteCard = (photoId: string, n: number) => {
    if (photoId === shownId && selected === n) setSelected(null);
    if (picking === n) setPicking(null);
    void deleteSessionCard(photoId, n).then(show);
  };

  // A card whose language isn't its print's (a German card taken for the English M19 #251): its print in that language,
  // looked up once per print and language while the page is open (a failure is asked again on the next visit).
  const askedLang = useRef(new Set<string>());
  useEffect(() => {
    for (const p of photos ?? []) {
      for (const c of p.cards) {
        const want = langPrintWanted(c);
        if (!want || langPrintOf(c)) continue;
        const key = `${p.id}:${c.n}:${want.set}|${want.cn}|${want.lang}`;
        if (askedLang.current.has(key)) continue;
        askedLang.current.add(key);
        void findLangPrint(want)
          .then((found) => updateSessionCard(p.id, c.n, (x) => withLangPrint(x, found)))
          .then((saved) => startTransition(() => show(saved)))
          .catch((e) => console.error('Scanner: finding the print in the card’s language', want, e));
      }
    }
  }, [photos, show]);

  // Every card's print and language are read (without the OCR files, an older install, nothing is).
  const checkable = !!rt.textModels?.available;
  // Each print's marks and year by id and face, for the cards of a scan made before the prints file had them.
  const marksOf = useMemo(() => printField(rt.printIndex?.prints, 'marks'), [rt.printIndex]);
  const yearOf = useMemo(() => printField(rt.printIndex?.prints, 'year'), [rt.printIndex]);
  // With the marks model installed, cards checked before it are read again once, and before the prints' years too
  // (scan-queue.ts needsCheck).
  const recheck = setMarksRecheck(checkable && !!rt.textModels?.hasMarks, !!yearOf, rt.textModels?.marksVersion ?? 1);
  const checkOpts = useMemo(() => (rt.textModels ? { models: rt.textModels, prints: true, language: true, marksOf, yearOf } : null), [rt.textModels, marksOf, yearOf]);

  // The installed detector: photos found with another (an older one) are found again once.
  const detector = rt.installed?.manifest.files.detector.sha256;

  /**
   * The next photo to name, loaded in the engine and its cards found while the one before is searched and saved: its
   * name job starts there (the engine doesn't wait for the page between two photos). For this engine and scan only.
   */
  const prefetch = useRef<{ photoId: string; engine: ScannerEngine; gen: number; found: Promise<FoundPhoto | null> } | null>(null);
  const dropPrefetch = () => {
    const x = prefetch.current;
    prefetch.current = null;
    if (x) void x.found.then((f) => f && x.engine.call({ type: 'releasePhoto', photoId: f.id }).catch(() => undefined));
  };
  /** Starts on the oldest photo still to name after `currentId`. */
  const prefetchAfter = (engine: ScannerEngine, currentId: string, my: number) => {
    if (prefetch.current || gen.current !== my) return;
    const q = photosRef.current.filter((x) => x.status === 'queued' && x.id !== currentId).sort((a, b) => a.addedAt - b.addedAt)[0];
    if (!q) return;
    const found = (async () => {
      const file = await photoFile(q.id);
      return file && gen.current === my ? await findCards(engine, new File([file], q.name, { type: q.type }), { scale: 1, modelThreshold: 0.2 }) : null;
    })().catch(() => null);
    prefetch.current = { photoId: q.id, engine, gen: my, found };
  };
  // The work, one job at a time: every photo named first, then the outlines of photos found with an older detector,
  // then the checks.
  useEffect(() => {
    if (rt.state !== 'ready' || job || !photos || !rt.engine) return;
    const shown = nextJob(photos, { check: checkable, detector });
    if (!shown) return;
    const engine = rt.engine;
    const my = gen.current;
    const live = () => gen.current === my;
    const started = (j: ScanJob) => ({ ...j, done: 0, total: j.kind === 'check' ? j.photos.reduce((n, x) => n + x.cards.length, 0) : 0 });
    setJob(started(shown));
    /** The job under way (the stored scan's, once read), for its error. */
    let current: ScanJob = shown;
    void (async () => {
      try {
        // The job as the stored scan has it. The page draws a job's last results as a transition, after the job's end:
        // its photos could still show them to do, and the same photo was named twice (2026-12-09).
        const stored = await sessionPhotos();
        if (!live()) return;
        const found = nextJob(stored, { check: checkable, detector });
        if (!found) {
          // Nothing left: the page catches up with the stored scan now (with the job's end, in one render).
          for (const x of stored) show(x);
          return;
        }
        if (JSON.stringify(found) !== JSON.stringify(shown)) setJob(started(found));
        const next = (current = found);
        // A photo found ahead for another job than this one (removed, cleared, another engine) goes.
        const pre = prefetch.current;
        const mine = pre && next.kind === 'name' && pre.photoId === next.photoId && pre.engine === engine && pre.gen === my ? pre : null;
        if (mine) prefetch.current = null;
        else dropPrefetch();
        if (next.kind === 'name') {
          const p = stored.find((x) => x.id === next.photoId)!;
          const file = await photoFile(p.id);
          if (!file) {
            if (mine) void mine.found.then((f) => f && engine.call({ type: 'releasePhoto', photoId: f.id }).catch(() => undefined));
            throw new Error('The photo’s file is missing from the scan');
          }
          // Found ahead (null when that failed: found here, and its error shows as usual).
          const found = (await mine?.found) ?? undefined;
          const scan = await scanPhoto(
            engine,
            new File([file], p.name, { type: p.type }),
            rt.namer,
            { scale: 1, modelThreshold: 0.2, cleanup: true, check: null, stop: () => !live(), found, onFeatures: () => prefetchAfter(engine, p.id, my) },
            (done, total) => setJob((j) => (live() && j ? { ...j, done, total } : j)),
          );
          try {
            const cards: StoredCard[] = [];
            const named = scan.cards.filter((c) => c.byMethod[CHECKED_METHOD]);
            // The cut-outs encoded together.
            const blobs = await Promise.all(named.map((c) => cropBlob(c.crop)));
            const crops = new Map<number, Blob>();
            named.forEach((c, i) => {
              cards.push({ n: c.n, quad: c.quad, heightPx: c.heightPx, source: c.source, result: c.byMethod[CHECKED_METHOD] });
              crops.set(c.n, blobs[i]);
            });
            const saved = live() ? await nameSessionPhoto(p.id, { width: scan.width, height: scan.height, cards, detector }, crops) : null;
            if (saved && live()) {
              for (const c of saved.cards) pictures.put(cutKey(p.id, c), crops.get(c.n)!);
              startTransition(() => show(saved));
            }
          } finally {
            disposePhoto(scan);
          }
        } else if (next.kind === 'refind') {
          // Found again with the new detector: a card the user hasn't made theirs takes the new outline when it
          // names the same card (scan-queue.ts takesNewOutline; a corrected outline fits the card better, and stays).
          const p = stored.find((x) => x.id === next.photoId)!;
          const file = await photoFile(p.id);
          if (!file) throw new Error('The photo’s file is missing from the scan');
          const scan = await scanPhoto(engine, new File([file], p.name, { type: p.type }), rt.namer, { scale: 1, modelThreshold: 0.2, cleanup: true, check: null, stop: () => !live() });
          try {
            const refound = new Map<number, { from: Quad; card: Refound }>();
            for (const c of p.cards) {
              if (keptAsIs(c)) continue;
              let best: (typeof scan.cards)[number] | null = null;
              let bestIoU = 0.5;
              for (const s of scan.cards) {
                const iou = quadIoU(c.quad, s.quad);
                if (iou >= bestIoU) [best, bestIoU] = [s, iou];
              }
              const result = best?.byMethod[CHECKED_METHOD];
              const was = c.result.candidates[0];
              const now = result?.candidates[0];
              if (!best || !result || !takesNewOutline(was, now) || sameQuad(best.quad, c.quad)) continue;
              refound.set(c.n, { from: c.quad, card: { quad: best.quad, heightPx: best.heightPx, crop: await cropBlob(best.crop), result } });
            }
            if (live() && detector) {
              const saved = await refindSessionPhoto(p.id, detector, refound);
              // The new cut-outs are at hand (one not taken, its card changed meanwhile, is freed with the next change).
              for (const [n, { card }] of refound) pictures.put(cutKey(p.id, { n, quad: card.quad }), card.crop);
              startTransition(() => show(saved));
            }
          } finally {
            disposePhoto(scan);
          }
        } else if (checkOpts) {
          // Every photo with cards to check, in one job: the next photo's cards are read during a photo's last checks.
          const files = await sessionPictures(next.photos.map((x) => x.photoId));
          // A photo without its file (never seen) fails, as it would to be named: else it would be asked again and again.
          for (const [i, { photoId }] of next.photos.entries()) if (!files[i] && live()) show(await failSessionPhoto(photoId, 'The photo’s file is missing from the scan'));
          const todo = next.photos.flatMap(({ photoId, cards: ns }, i) => {
            const p = stored.find((x) => x.id === photoId);
            const file = files[i];
            return p && file ? [{ p, file, cards: p.cards.filter((c) => ns.includes(c.n)) }] : [];
          });
          await checkPhotos(
            engine,
            todo.map(({ file, cards }) => ({ file, cards: cards.map((c) => ({ quad: c.quad, result: c.result })) })),
            checkOpts,
            async (i, k, { result, check, way }) => {
              if (!live()) return;
              const { p, cards } = todo[i];
              const card = cards[k];
              // The card as it is now: an outline moved meanwhile is checked again on its own. Its top 20 as the check
              // saw them (an older scan's get their prints' marks); the search's result the other way up when the check
              // took it that way (its text read that way).
              const more = result.more;
              const saved = await updateSessionCard(p.id, card.n, (c) => {
                if (!sameQuad(c.quad, card.quad)) return c;
                const kept = way ? { result: way } : more && c.result.more ? { result: { ...c.result, more } } : {};
                return { ...c, check: withoutLines(check), ...kept };
              });
              // Cards finish out of order (several are checked at once): counted, with the card, in one update.
              startTransition(() => {
                show(saved);
                setJob((j) => j && { ...j, done: j.done + 1 });
              });
            },
            () => !live() || shouldYield(photosRef.current),
            // A card deleted meanwhile, or its photo removed: passed over if not started yet.
            (i, k) => {
              const p = photosRef.current.find((x) => x.id === todo[i].p.id);
              return !p?.cards.some((c) => c.n === todo[i].cards[k].n);
            },
          );
        }
      } catch (e) {
        // Stopped (cleared, the page left, or the engine or index closed under it): the photo stays queued, or its
        // cards to check, for the next job.
        if (!live() || e instanceof ScanStopped || e instanceof ClosedError) return;
        const msg = (e as Error).message;
        // Plain words on the page, the details in the console.
        console.error(`Scanner: ${current.kind === 'name' ? 'naming a photo’s cards' : current.kind === 'refind' ? 'finding a photo’s cards again' : 'checking cards'}`, e);
        if (current.kind === 'name') show(await failSessionPhoto(current.photoId, msg));
        else if (current.kind === 'refind') {
          // Its cards stay as they were, and it isn't tried again with this detector.
          if (detector) show(await refindSessionPhoto(current.photoId, detector, new Map()));
        } else setError('Some cards’ print and language couldn’t be read: the Scanner tries again. If this message keeps coming back, reload the page.');
      } finally {
        if (live()) setJob(null);
      }
    })();
  }, [rt.state, rt.engine, rt.namer, job, photos, checkable, checkOpts, show]);

  // The cards whose prints' pictures couldn't be loaded ("no pictures") are read again by themselves once the work is
  // done: after PICTURES_RETRY_MS's waits (counted from this opening), at once when the connection comes back, the tab
  // in view. `queued`: marked to be read again, not read yet.
  const missed = useMemo(() => {
    let open = 0;
    let queued = 0;
    for (const p of photos ?? []) for (const c of p.cards) if (missedPictures(c)) c.check!.retry ? queued++ : open++;
    return { open, queued };
  }, [photos]);
  const picturesTries = useRef(0);
  const idle = !job;
  useEffect(() => {
    if (!missed.open) {
      // Every such card read with its pictures (or gone): the waits start over.
      if (!missed.queued) picturesTries.current = 0;
      return;
    }
    if (rt.state !== 'ready' || !checkable || !idle || missed.queued) return;
    let due = false;
    let timer: number | undefined;
    const stop = () => {
      window.clearTimeout(timer);
      window.removeEventListener('online', whenDue);
      document.removeEventListener('visibilitychange', onShown);
    };
    const retry = () => {
      stop();
      picturesTries.current++;
      void retrySessionPictures()
        .then((changed) => changed.forEach(show))
        .catch((e) => console.error('Scanner: marking the cards without pictures to be read again', e));
    };
    // A hidden tab waits to be shown: Chrome slows it, and its picture fetches can fail.
    const whenDue = () => {
      due = true;
      if (document.visibilityState === 'visible') retry();
    };
    const onShown = () => due && document.visibilityState === 'visible' && retry();
    const wait = PICTURES_RETRY_MS[picturesTries.current];
    if (wait !== undefined) timer = window.setTimeout(whenDue, wait);
    window.addEventListener('online', whenDue);
    document.addEventListener('visibilitychange', onShown);
    return stop;
  }, [missed.open, missed.queued, idle, rt.state, checkable, show]);

  const addFiles = async (files: File[]) => {
    const images = files.filter((f) => f.type.startsWith('image/'));
    if (!images.length) return;
    const rows = await addSessionPhotos(images);
    // Their files are at hand: shown without reading them back.
    rows.forEach((r, i) => pictures.put(r.id, images[i]));
    setPhotos((ps) => [...(ps ?? []), ...rows]);
    setShownId((id) => id ?? rows[0].id);
  };

  const shown = photos?.find((p) => p.id === shownId) ?? null;

  /**
   * A card at corners the user gave (a moved outline, or a missed card): named and checked again at full resolution.
   * Moved again before that's done, only the last outline counts: an older one is dropped (its check skipped, nothing
   * saved), and the card stays drawn where it was last dropped (it used to jump back when the older one finished).
   */
  const outline = async (photoId: string, quad: Quad, n: number | null) => {
    const p = photosRef.current.find((x) => x.id === photoId);
    const engine = rt.engine;
    if (!p || !engine || !rt.namer) return;
    const my = gen.current;
    const key = `${p.id}:${n}`;
    const token = ++outlineSeq.current;
    if (n !== null) latestOutline.current.set(key, token);
    // Still the card's last outline (a missed card being added has no other).
    const latest = () => gen.current === my && (n === null || latestOutline.current.get(key) === token);
    setEditing((k) => k + 1);
    if (n !== null) {
      setRenaming((s) => new Set(s).add(key));
      setMoved((m) => new Map(m).set(key, quad));
    }
    let id: string | null = null;
    try {
      const file = await photoFile(p.id);
      if (!file) throw new Error('The photo’s file is missing from the scan');
      id = (await loadPhoto(engine, file)).id;
      const [named] = await nameQuads(engine, id, [quad], rt.namer);
      const result = named.byMethod[CHECKED_METHOD];
      const crop = await cropBlob(named.crop);
      named.crop.close();
      if (!result || !latest()) return;
      let check: StoredCard['check'];
      // The check may take the card the other way up (its text read that way): the search's result that way then.
      let taken = result;
      if (checkOpts && rt.textModels?.available && result.more) {
        const out = await checkCard(engine, checkOpts.models, id, quad, result, checkOpts);
        check = withoutLines(out.check);
        taken = out.way ?? result;
      }
      if (!latest()) return;
      const old = n === null ? undefined : p.cards.find((c) => c.n === n);
      const saved = await putSessionCard(p.id, { n: n ?? 0, quad, heightPx: named.heightPx, source: old?.source ?? 'user', result: taken, ...(check ? { check } : {}) }, crop, { outline: true });
      if (saved) {
        pictures.put(cutKey(p.id, { n: saved.n, quad }), crop);
        show(saved.photo);
        setSelected(saved.n);
      }
    } catch (e) {
      console.error('Scanner: naming a card at new corners', e);
      if (latest()) setError('The card couldn’t be named at these corners: move a corner to try again, or reload the page.');
    } finally {
      if (id) await engine.call({ type: 'releasePhoto', photoId: id }).catch(() => undefined);
      if (gen.current === my) setEditing((k) => k - 1);
      // Its ring and its drawn outline are the last outline's: an older one leaves them.
      if (latest()) {
        if (n !== null) latestOutline.current.delete(key);
        setRenaming((s) => {
          const next = new Set(s);
          next.delete(key);
          return next;
        });
        setMoved((m) => {
          const next = new Map(m);
          next.delete(key);
          return next;
        });
      }
    }
  };

  // Cards to review, in photo order: "Next to review" goes through them.
  const listedCards = useMemo(() => (photos ?? []).flatMap((p) => p.cards.map((c) => ({ p, c }))), [photos]);
  const { toReview, pending } = useMemo(() => {
    const status = (c: StoredCard) => cardStatus(c, { checking: checkable });
    return {
      toReview: listedCards.filter(({ c }) => !c.sentAt && (status(c) === 'review' || status(c) === 'unknown')),
      pending: listedCards.filter(({ c }) => status(c) === 'pending').length,
    };
    // `recheck`: the statuses depend on it (cardStatus reads it).
  }, [listedCards, checkable, recheck]); // eslint-disable-line react-hooks/exhaustive-deps
  const nextToReview = () => {
    if (!toReview.length) return;
    const at = toReview.findIndex(({ p, c }) => p.id === shownId && selected !== null && c.n === selected);
    const { p, c } = toReview[(at + 1) % toReview.length];
    setShownId(p.id);
    setSelected(c.n);
  };
  /** Every card that can be exported, those already added included (they can be added again). */
  const items = useMemo(() => toExportItems(photos ?? [], { sent: true }), [photos]);
  const sentKeys = useMemo(() => new Set((photos ?? []).flatMap((p) => p.cards.filter((c) => c.sentAt).map((c) => `${p.id}:${c.n}`))), [photos]);
  const unsent = useMemo(() => listedCards.filter(({ c }) => !c.sentAt).length, [listedCards]);
  const reviewPhotos = new Set(toReview.map(({ p }) => p.id)).size;
  /** The cards left out of the export, and those already added chosen again (photo id:number), kept while the page is
   * open: "Which cards to add?" sets them. */
  const [choice, setChoice] = useState<ExportChoice>(ALL_NEW);
  const chosenCount = useMemo(() => items.filter((i) => isChosen(choice, i.key, sentKeys.has(i.key))).length, [items, choice, sentKeys]);
  /** "Which cards to add?" is open. */
  const [choosing, setChoosing] = useState(false);
  /** The cards chosen when the export opened: cards found after that don't join it. */
  const [exportKeys, setExportKeys] = useState<ReadonlySet<string> | null>(null);
  const exportItems = useMemo(() => (exporting && exportKeys ? items.filter((i) => exportKeys.has(i.key)) : NO_ITEMS), [exporting, exportKeys, items]);
  const exportPhotos = new Set(exportItems.map((i) => i.key.slice(0, i.key.lastIndexOf(':')))).size;
  /** "Clear scan…": asked first. */
  const [confirmClear, setConfirmClear] = useState(false);
  /** Moxfield's cards for the prints in another language being found, before the export opens. */
  const [findingCards, setFindingCards] = useState(false);
  /**
   * "Continue" with the cards chosen: on Moxfield, a print in another language is added as itself through Moxfield's
   * card for it, so those cards are found first (once each). Then the export, with those cards only.
   */
  const startExport = async (keys: string[]) => {
    const chosen = new Set(keys);
    const todo = site.type === 'moxfield' ? moxfieldIdsToFind(photosRef.current, { sent: true }).filter((t) => chosen.has(`${t.photoId}:${t.n}`)) : [];
    if (todo.length) {
      setFindingCards(true);
      try {
        await findMoxfieldCards(todo, async (t, moxfieldId) => {
          show(
            await updateSessionCard(t.photoId, t.n, (c) => {
              const lp = langPrintOf(c);
              return lp?.scryfallId === t.scryfallId ? { ...c, langPrint: { ...lp, moxfieldId } } : c;
            }),
          );
        });
      } catch (e) {
        console.error('Scanner: finding the cards in their language on Moxfield', e);
        setError(`Couldn't reach ${site.label} to find the cards in their language. Try again in a moment.`);
        setChoosing(false);
        return;
      } finally {
        setFindingCards(false);
      }
    }
    setExportKeys(chosen);
    setChoosing(false);
    setExporting(true);
  };
  /** Photos dropped anywhere on the page or pasted are added, unless a dialog is open. */
  const dialogOpen = picking !== null || exporting || choosing || confirmClear || pickingExport || viewedExport !== null;
  const dropping = usePhotoDrop(visible && rt.state === 'ready', !dialogOpen, (files) => void addFiles(files));

  /** "That's right" for the selected card (Y): its card and print kept as shown, when it's orange or red. */
  const confirmSelected = () => {
    const c = shown && selected !== null ? shown.cards.find((x) => x.n === selected) : undefined;
    if (shown && c && canConfirm(c, cardStatus(c, { checking: checkable }))) editCard(shown.id, c.n, confirmPick);
  };

  // Keys: A adds a missed card, Esc stops (or lets go of the selected card), N goes to the next card to review, Y says
  // the selected card is right (only while the page is shown, and no dialog is open for the last two).
  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape') {
        // Stops adding a card, else lets go of the selected one (its panel closes), unless it closes a dialog.
        if (adding) setAdding(false);
        else if (!dialogOpen) setSelected(null);
      } else if (e.key === 'a' || e.key === 'A') shown?.status === 'named' && !dialogOpen && setAdding(true);
      else if (e.key === 'n' || e.key === 'N') !dialogOpen && nextToReview();
      else if (e.key.toUpperCase() === CONFIRM_KEY) !dialogOpen && confirmSelected();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const removePhoto = async (id: string) => {
    if (prefetch.current?.photoId === id) dropPrefetch();
    await removeSessionPhoto(id);
    setPhotos((ps) => ps?.filter((p) => p.id !== id) ?? null);
    if (shownId === id) setShownId(photosRef.current.find((p) => p.id !== id)?.id ?? null);
  };
  /** Stops everything (the running job stops at its next card) and empties the scan. */
  const clearScan = async () => {
    gen.current++;
    dropPrefetch();
    setJob(null);
    setPhotos([]);
    setShownId(null);
    setSelected(null);
    setChoice(ALL_NEW);
    setRenaming(new Set());
    setMoved(new Map());
    latestOutline.current.clear();
    setEditing(0);
    await clearScannerSession();
  };
  const retryPhoto = async (p: StoredPhoto) => show(await retrySessionPhoto(p.id));

  // Kept running behind another page: its dialogs and modes close, its work goes on.
  useEffect(() => {
    if (visible) return;
    setAdding(false);
    setPicking(null);
    setExporting(false);
    setChoosing(false);
    setConfirmClear(false);
    setPickingExport(false);
    setViewedExport(null);
  }, [visible]);

  // The work left (scan-progress.ts): the progress bar, the menu's "Running" entry (scan-activity.ts), and closing
  // the Scanner once idle away.
  const counts = useMemo(() => scanCounts(photos ?? [], checkable), [photos, checkable, recheck]); // eslint-disable-line react-hooks/exhaustive-deps
  const { toName, toCheck } = counts;
  const canRun = rt.state === 'starting' || rt.state === 'loading' || rt.state === 'ready';
  const toRefind = useMemo(() => (photos ?? []).filter((p) => needsRefind(p, detector)).length, [photos, detector]);
  const busy = !!photos && canRun && (toName > 0 || toCheck > 0 || toRefind > 0 || !!job);
  // The photos found again in this run (from the first job of it): "photo 3 of 52".
  const refindRun = useRef(0);
  if (toRefind > refindRun.current) refindRun.current = toRefind;
  if (!toRefind && job?.kind !== 'refind') refindRun.current = 0;
  const refinding = job?.kind === 'refind' ? { at: refindRun.current - toRefind + 1, of: refindRun.current } : null;
  /** What was done when the work last started: the progress counts from there. */
  const runBase = useRef<RunBase | null>(null);
  const base: RunBase = runBase.current ?? { named: counts.named, checked: counts.checked, read: counts.read };
  const finding = job?.kind === 'name' ? { done: job.done, total: job.total } : undefined;
  const progress = busy && rt.state === 'ready' ? scanProgress(photos ?? [], base, checkable, finding) : null;
  // The entry is written when the progress changes (not on every render).
  // The photos being worked on, for a tab watching the scan.
  const workingOn = job ? (job.kind === 'check' ? job.photos.map((x) => x.photoId) : [job.photoId]) : [];
  const progressKey = JSON.stringify([progress, workingOn, refinding, recheck]);
  useEffect(() => {
    if (!busy) {
      runBase.current = null;
      void setScanActivity(null);
      return;
    }
    runBase.current ??= base;
    const at = Date.now();
    if (rt.state !== 'ready') void setScanActivity({ phase: 'starting', done: 0, total: 0, at });
    else if (refinding) void setScanActivity({ phase: 'refind', done: refinding.at - 1, total: refinding.of, photo: refinding, photoIds: workingOn, recheck, at });
    else if (progress) void setScanActivity({ phase: progress.step === 1 ? 'name' : 'check', done: progress.done, total: progress.total, photo: progress.photo, card: progress.card, photoIds: workingOn, recheck, at });
  }, [busy, rt.state, progressKey]);
  useEffect(() => () => void setScanActivity(null), []);
  useIdleAway(visible, !busy && editing === 0, onIdleAway);
  // The text models loaded and their usual shapes compiled ahead of the first card (7–8 s on the first card
  // otherwise), once no photo waits to be named: the rows come first.
  useEffect(() => {
    if (rt.state === 'ready' && checkable && !toName) void rt.textModels?.warm();
  }, [rt.state, checkable, toName, rt.textModels]);

  const jobPhoto = job?.kind === 'name' ? photos?.find((p) => p.id === job.photoId) : undefined;
  const pickingCard = shown && picking !== null ? shown.cards.find((c) => c.n === picking) : undefined;
  const pickingCutout = usePicture(shown && pickingCard ? cutKey(shown.id, pickingCard) : null, pictures);
  const checkingShown: 'now' | 'waiting' | 'off' = !checkable ? 'off' : job?.kind === 'check' && job.photos.some((x) => x.photoId === shownId) ? 'now' : 'waiting';

  // The handlers given to the thumbnails and the shown photo stay the same from one render to the next (they call the
  // latest ones): those parts then draw again only when what they show changes.
  const latest = useRef({ outline, editCard, deleteCard, removePhoto, retryPhoto, shownId });
  latest.current = { outline, editCard, deleteCard, removePhoto, retryPhoto, shownId };
  const actions = useMemo<ShownPhotoActions>(
    () => ({
      outline: (photoId, quad, n) => void latest.current.outline(photoId, quad, n),
      edit: (photoId, n, change) => latest.current.editCard(photoId, n, change),
      remove: (photoId, n) => latest.current.deleteCard(photoId, n),
      pickPrint: setPicking,
      setAdding,
    }),
    [],
  );
  const showPhoto = useCallback((id: string) => {
    if (id !== latest.current.shownId) setSelected(null);
    setShownId(id);
  }, []);
  const retryShown = useCallback((p: StoredPhoto) => void latest.current.retryPhoto(p), []);
  const removeShown = useCallback((id: string) => void latest.current.removePhoto(id), []);

  // Until it's ready, the Scanner takes the whole page (its work and the scan wait meanwhile).
  if (rt.state !== 'ready') return visible ? <ScannerSetup rt={rt} error={error} /> : null;

  return (
    <PicturesContext.Provider value={pictures}>
    <Stack style={visible ? undefined : { display: 'none' }}>
      <ScanHeader
        marks={!!rt.textModels?.hasMarks}
        aside={
          <Tooltip label={`Ready ${((rt.readyIn ?? 0) / 1000).toFixed(1)} s after opening`} disabled={rt.readyIn === null}>
            <Text size="xs" c="dimmed">
              Ready · knows every card up to {rt.installed ? longDate(rt.installed.manifest.created) : '…'}
              {rt.backend && rt.backend !== 'webgpu' ? ' · slower in this browser' : ''}
              {rt.indexUpdating ? ' · adding the newest cards…' : ''}
            </Text>
          </Tooltip>
        }
      />

      {rt.modelUpdate && (
        <Alert color="blue" title="A new version of the Scanner is out">
          <Group>
            {!!rt.needed && <Text size="sm">About {mb(rt.needed)} to download.</Text>}
            <Button size="xs" onClick={() => void rt.getFiles()} disabled={!!job}>
              Update
            </Button>
          </Group>
        </Alert>
      )}
      {(rt.error || error) && (
        <Alert color="red" withCloseButton onClose={() => setError(null)}>
          {error ?? rt.error}
        </Alert>
      )}

      {/* The drop panel: its dashed border says photos can be dropped on it at any time (anywhere on the page, in fact),
          and it lights up while they're dragged over the page. */}
      <Card
        withBorder
        pos="relative"
        style={{
          border: `2px dashed ${dropping ? 'var(--mantine-color-blue-5)' : 'var(--mantine-color-default-border)'}`,
          background: dropping ? 'var(--mantine-color-blue-light)' : undefined,
          transition: 'border-color 120ms ease, background-color 120ms ease',
        }}
      >
        {!photos?.length ? (
          <Center mih={EMPTY_PANEL_HEIGHT}>
            {photos === null ? (
              <Loader />
            ) : (
              <Stack align="center" gap="sm">
                <IconPhotoPlus size={52} stroke={1.3} color={dropping ? 'var(--mantine-color-blue-6)' : 'var(--mantine-color-dimmed)'} />
                <Text size="lg" fw={500} ta="center">
                  {dropping ? 'Let go to add the photos' : 'Drop photos of your cards here'}
                </Text>
                {/* While photos are dragged over, only "Let go…" shows (the rest keeps its place). */}
                <Stack align="center" gap="sm" style={dropping ? { visibility: 'hidden' } : undefined}>
                  <Text size="sm" c="dimmed" ta="center">
                    or paste them with <PasteKeys />
                  </Text>
                  <AddPhotosButton size="md" onFiles={(files) => void addFiles(files)} />
                  <Text size="xs" c="dimmed" ta="center">
                    Several at once. Full camera resolution reads the most.
                  </Text>
                </Stack>
              </Stack>
            )}
          </Center>
        ) : (
          <Stack gap="sm">
            {refinding && (
              <Stack gap={4}>
                <Text size="sm">Improving the outlines with the newer version · photo {refinding.at} of {refinding.of}</Text>
                <JobProgress size="sm" done={refinding.at - 1} total={refinding.of} color="violet" />
              </Stack>
            )}
            {progress && !refinding && (
              <Stack gap={4}>
                <Text size="sm">{progressText(progress, jobPhoto?.name)}</Text>
                <JobProgress size="sm" done={progress.done} total={progress.total} note={progress.steps > 1 ? `step ${progress.step} of ${progress.steps}` : undefined} color="violet" />
              </Stack>
            )}
            <PhotoStrip
              photos={photos}
              shownId={shownId}
              onShow={showPhoto}
              summaryOf={(p) =>
                photoSummary(p, {
                  checking: checkable,
                  finding: job?.kind === 'name' && job.photoId === p.id,
                  reading: job?.kind === 'check' && job.photos.some((x) => x.photoId === p.id),
                })
              }
              onRetry={retryShown}
              onRemove={removeShown}
              end={DROP_MORE}
            />
            <Group justify="space-between">
              <Group gap="xs">
                <Text size="sm">
                  {listedCards.length} card{listedCards.length === 1 ? '' : 's'} in {photos.length} photo{photos.length === 1 ? '' : 's'}
                  {toReview.length ? ` · ${toReview.length} to review${reviewPhotos > 1 ? ` in ${reviewPhotos} photos` : ''}` : ''}
                  {pending ? ` · ${pending} being read` : ''}
                </Text>
                {toReview.length > 0 && (
                  <Button size="compact-sm" variant="subtle" rightSection={<IconArrowRight size={14} />} onClick={nextToReview}>
                    Next to review <Kbd ml={4}>N</Kbd>
                  </Button>
                )}
              </Group>
              <Group gap="xs">
                {recentExports.length > 0 && (
                  <Button size="xs" variant="subtle" onClick={() => (recentExports.length === 1 ? setViewedExport(recentExports[0].id!) : setPickingExport(true))}>
                    Recent exports
                  </Button>
                )}
                <Tooltip label="Stops the scan and empties it: photos, cards and corrections" withinPortal>
                  <Button size="xs" variant="default" color="red" onClick={() => setConfirmClear(true)}>
                    Clear scan…
                  </Button>
                </Tooltip>
                <AddPhotosButton size="xs" variant="light" onFiles={(files) => void addFiles(files)} />
                {canExport && (
                  <Tooltip label={`${pending} card${pending === 1 ? ' is' : 's are'} still being read: ${pending === 1 ? 'its' : 'their'} print and language may change`} disabled={!pending} withinPortal>
                    <Button size="xs" onClick={() => setChoosing(true)} disabled={!items.length}>
                      {chosenCount ? `Add ${chosenCount} card${chosenCount === 1 ? '' : 's'} to ${site.label}…` : `Add cards to ${site.label}…`}
                    </Button>
                  </Tooltip>
                )}
              </Group>
            </Group>
          </Stack>
        )}
        {dropping && !!photos?.length && (
          <Center
            pos="absolute"
            inset={0}
            style={{ zIndex: 2, pointerEvents: 'none', borderRadius: 'inherit', background: 'color-mix(in srgb, var(--mantine-color-body) 75%, transparent)' }}
          >
            <Group gap="xs" c="blue.6">
              <IconPhotoPlus size={28} stroke={1.5} />
              <Text size="lg" fw={500}>
                Let go to add the photos
              </Text>
            </Group>
          </Center>
        )}
      </Card>

      {shown && (
        <ShownPhoto
          photo={shown}
          visible={visible}
          checking={checkingShown}
          recheck={recheck}
          selected={selected}
          onSelect={setSelected}
          renaming={renaming}
          moved={moved}
          actions={actions}
          adding={adding}
          editing={editing > 0}
        />
      )}

      {shown && pickingCard && rt.printIndex && (
        <ScanPrintPicker
          card={pickingCard}
          cutout={pickingCutout}
          prints={rt.printIndex.prints}
          onClose={() => setPicking(null)}
          // A finish picked with it (its foil or etched button), else the one read on the card.
          onPick={(p, finish) => editCard(shown.id, pickingCard.n, (c) => ({ ...c, edit: { ...c.edit, print: p, finish } }))}
        />
      )}
      <ScanExportChoice
        opened={choosing}
        photos={photos ?? []}
        checking={checkable}
        choice={choice}
        onChoice={setChoice}
        siteLabel={site.label}
        busy={findingCards}
        onNext={(keys) => void startExport(keys)}
        onReview={() => {
          setChoosing(false);
          nextToReview();
        }}
        onClose={() => setChoosing(false)}
      />
      <ExportDialog
        opened={exporting}
        onClose={() => setExporting(false)}
        site={site}
        // Closed, it gets none: it would plan the export again on each change of the scan.
        items={exportItems}
        sourceAccountKey={null}
        source={`Scanner (${exportPhotos} photo${exportPhotos === 1 ? '' : 's'})`}
        onStarted={() => {
          const sent = new Set(exportItems.map((i) => i.key));
          void markSessionSent([...sent]).then((changed) => changed.forEach(show));
          // Added again: left out of the next export unless chosen again once more.
          setChoice((c) => ({ excluded: c.excluded, again: new Set([...c.again].filter((k) => !sent.has(k))) }));
        }}
      />
      <RecentExportsModal
        opened={pickingExport}
        ops={recentExports}
        onPick={(id) => {
          setPickingExport(false);
          setViewedExport(id);
        }}
        onClose={() => setPickingExport(false)}
      />
      <ExportProgressModal opId={viewedExport} onClose={() => setViewedExport(null)} />
      <Modal opened={confirmClear} onClose={() => setConfirmClear(false)} title="Clear the scan?" centered>
        <Stack>
          <Text size="sm">
            Its {plural(photos?.length ?? 0, 'photo')} and {plural(listedCards.length, 'card')} go, with your corrections{busy ? ', and the work under way stops' : ''}. This can’t be undone.
          </Text>
          {canExport && unsent > 0 && (
            <Text size="sm">
              {unsent === listedCards.length ? `None of them has been added to ${site.label} yet.` : `${plural(unsent, 'card')} ${unsent === 1 ? 'hasn’t' : 'haven’t'} been added to ${site.label} yet.`}
            </Text>
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setConfirmClear(false)}>
              Cancel
            </Button>
            <Button
              color="red"
              onClick={() => {
                setConfirmClear(false);
                void clearScan();
              }}
            >
              Clear scan
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
    </PicturesContext.Provider>
  );
}
