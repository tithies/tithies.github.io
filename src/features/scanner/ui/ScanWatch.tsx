import { Alert, Button, Card, Center, Group, Kbd, Loader, Stack, Text } from '@mantine/core';
import { IconArrowRight } from '@tabler/icons-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { longDate } from '@/lib/format';
import { JobProgress } from '@/lib/ui/JobProgress';
import { hasMarks, hasOcr, installedFiles } from '../published';
import { setRecheckKey } from '../scan-queue';
import { readScanActivity, scanActivityText } from '../scan-activity';
import { cardStatus } from '../scan-export';
import { photoSummary } from '../scan-progress';
import { keepUnchanged, sessionPhotos, type StoredCard, type StoredPhoto } from '../scan-session';
import { PicturesContext, usePictures } from './pictures';
import { PhotoStrip, plural } from './PhotoStrip';
import type { Checking } from './ScanCardParts';
import { ScanHeader } from './ScanHeader';
import { ShownPhoto } from './ShownPhoto';

/**
 * The Scanner page of a tab while another tab runs the Scanner (the Web Lock in ScanPage): the same scan, as it is
 * stored, followed live (Dexie's live queries see the other tab's writes), with its progress (scan-activity.ts). It
 * only shows: it starts nothing (the other tab loads the files and does the work), and changes nothing. It takes over
 * when the other tab closes (ScanPage then shows ScanSession).
 */
export function ScanWatch({ visible }: { visible: boolean }) {
  const read = useLiveQuery(sessionPhotos, []) ?? null;
  // Read again on each of the other tab's writes: the photos and cards that didn't change are kept as they were, so
  // only what changed draws again.
  const kept = useRef<StoredPhoto[]>([]);
  const photos = useMemo(() => {
    if (!read) return null;
    const before = new Map(kept.current.map((p) => [p.id, p]));
    return (kept.current = read.map((p) => keepUnchanged(before.get(p.id), p)));
  }, [read]);
  const activity = useLiveQuery(readScanActivity, []) ?? null;
  const installed = useLiveQuery(installedFiles, []) ?? null;
  const checkable = !!installed && hasOcr(installed);
  const marks = !!installed && hasMarks(installed);
  // The same cards still to read as the tab that works (scan-queue.ts needsCheck): it says what it reads again.
  const recheck = setRecheckKey(checkable && marks ? (activity?.recheck ?? 0) : 0);
  const pictures = usePictures(photos);
  const [shownId, setShownId] = useState<string | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  // The photo chosen, else the first (a photo removed in the other tab: the first again).
  const shown = photos?.find((p) => p.id === shownId) ?? photos?.[0] ?? null;
  const working = new Set(activity?.photoIds ?? []);
  const shownRef = useRef<string | null>(null);
  shownRef.current = shown?.id ?? null;
  const showPhoto = useCallback((id: string) => {
    if (id !== shownRef.current) setSelected(null);
    setShownId(id);
  }, []);
  const phase = activity?.phase;

  const cards = useMemo(() => (photos ?? []).flatMap((p) => p.cards.map((c) => ({ p, c }))), [photos]);
  const statusOf = (c: StoredCard) => cardStatus(c, { checking: checkable });
  const toReview = cards.filter(({ c }) => !c.sentAt && (statusOf(c) === 'review' || statusOf(c) === 'unknown'));
  const pending = cards.filter(({ c }) => statusOf(c) === 'pending').length;
  const reviewPhotos = new Set(toReview.map(({ p }) => p.id)).size;
  const nextToReview = () => {
    if (!toReview.length) return;
    const at = toReview.findIndex(({ p, c }) => p.id === shown?.id && selected !== null && c.n === selected);
    const { p, c } = toReview[(at + 1) % toReview.length];
    setShownId(p.id);
    setSelected(c.n);
  };

  // Keys: N goes to the next card to review, Esc lets go of the selected one (only while the page is shown).
  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.key === 'Escape') setSelected(null);
      else if (e.key === 'n' || e.key === 'N') nextToReview();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const checkingShown: Checking = !checkable ? 'off' : phase === 'check' && !!shown && working.has(shown.id) ? 'now' : 'waiting';

  if (!photos)
    return visible ? (
      <Center mih={200}>
        <Loader />
      </Center>
    ) : null;

  return (
    <PicturesContext.Provider value={pictures}>
    <Stack style={visible ? undefined : { display: 'none' }}>
      <ScanHeader
        marks={marks}
        aside={
          installed && (
            <Text size="xs" c="dimmed">
              Knows every card up to {longDate(installed.manifest.created)}
            </Text>
          )
        }
      />
      <Alert color="blue" title="The Scanner is running in another tab">
        This one shows the same scan as it goes: to add photos or change cards, use that tab. This tab takes over when the other one closes.
      </Alert>

      <Card withBorder>
        <Stack gap="sm">
          {activity && (
            <Stack gap={4}>
              <Text size="sm">{scanActivityText(activity)}</Text>
              {phase !== 'starting' && <JobProgress size="sm" done={activity.done} total={activity.total} color="violet" />}
            </Stack>
          )}
          {photos.length ? (
            <>
              <PhotoStrip
                photos={photos}
                shownId={shown?.id ?? null}
                onShow={showPhoto}
                summaryOf={(p) => photoSummary(p, { checking: checkable, finding: phase === 'name' && working.has(p.id), reading: phase === 'check' && working.has(p.id) })}
              />
              <Group gap="xs">
                <Text size="sm">
                  {plural(cards.length, 'card')} in {plural(photos.length, 'photo')}
                  {toReview.length ? ` · ${toReview.length} to review${reviewPhotos > 1 ? ` in ${reviewPhotos} photos` : ''}` : ''}
                  {pending ? ` · ${pending} being read` : ''}
                </Text>
                {toReview.length > 0 && (
                  <Button size="compact-sm" variant="subtle" rightSection={<IconArrowRight size={14} />} onClick={nextToReview}>
                    Next to review <Kbd ml={4}>N</Kbd>
                  </Button>
                )}
              </Group>
            </>
          ) : (
            <Text size="sm" c="dimmed">
              No photo in the scan yet.
            </Text>
          )}
        </Stack>
      </Card>

      {shown && <ShownPhoto photo={shown} visible={visible} checking={checkingShown} recheck={recheck} selected={selected} onSelect={setSelected} />}
    </Stack>
    </PicturesContext.Provider>
  );
}
