import { Alert, Button, Card, Center, Group, Image, Kbd, Loader, Stack, Text } from '@mantine/core';
import { IconArrowRight } from '@tabler/icons-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useState } from 'react';
import { longDate } from '@/lib/format';
import { JobProgress } from '@/lib/ui/JobProgress';
import type { LabelCard } from '../labels';
import { hasMarks, hasOcr, installedFiles } from '../published';
import { setMarksRecheck } from '../scan-queue';
import { readScanActivity, scanActivityText } from '../scan-activity';
import { cardStatus, chosenPrint } from '../scan-export';
import { photoSummary } from '../scan-progress';
import { sessionPhotos, type StoredCard } from '../scan-session';
import { useBlobUrls } from './blob-urls';
import { LabelEditor } from './LabelEditor';
import { PhotoStrip, plural } from './PhotoStrip';
import { cutKey, STATUS_COLOR, type Checking } from './ScanCardParts';
import { ScanCardPanel } from './ScanCardPanel';
import { ScanHeader } from './ScanHeader';
import { ScanTable } from './ScanTable';

/**
 * The Scanner page of a tab while another tab runs the Scanner (the Web Lock in ScanPage): the same scan, as it is
 * stored, followed live (Dexie's live queries see the other tab's writes), with its progress (scan-activity.ts). It
 * only shows: it starts nothing (the other tab loads the files and does the work), and changes nothing. It takes over
 * when the other tab closes (ScanPage then shows ScanSession).
 */
export function ScanWatch({ visible }: { visible: boolean }) {
  const photos = useLiveQuery(sessionPhotos, []) ?? null;
  const activity = useLiveQuery(readScanActivity, []) ?? null;
  const installed = useLiveQuery(installedFiles, []) ?? null;
  const checkable = !!installed && hasOcr(installed);
  const marks = !!installed && hasMarks(installed);
  // The same cards still to read as the tab that works (scan-queue.ts needsCheck).
  setMarksRecheck(checkable && marks);
  const urlOf = useBlobUrls(photos);
  const [shownId, setShownId] = useState<string | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [rowHover, setRowHover] = useState<number | null>(null);
  // The photo chosen, else the first (a photo removed in the other tab: the first again).
  const shown = photos?.find((p) => p.id === shownId) ?? photos?.[0] ?? null;
  const working = new Set(activity?.photoIds ?? []);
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
  const labelCards = useMemo<LabelCard[]>(
    () =>
      (shown?.cards ?? []).map((c) => {
        const pr = chosenPrint(c);
        return { id: String(c.n), name: pr?.name ?? '?', set: pr?.set, cn: pr?.cn, quad: c.quad };
      }),
    [shown],
  );
  const cardOf = (id: string) => shown?.cards.find((x) => String(x.n) === id);

  if (!photos)
    return visible ? (
      <Center mih={200}>
        <Loader />
      </Center>
    ) : null;

  return (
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
                onShow={(id) => {
                  setShownId(id);
                  if (id !== shown?.id) setSelected(null);
                }}
                urlOf={urlOf}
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

      {shown && (
        <Stack gap="xs">
          <Text size="sm" fw={600}>
            {shown.name}
            {shown.status === 'failed' && (
              <Text span c="red" size="sm" fw={400}>
                {' '}
                · couldn't be scanned: {shown.error}
              </Text>
            )}
          </Text>
          {shown.status === 'named' ? (
            <>
              <Text size="xs" c="dimmed">
                Point at a card to see what it's taken for. Ctrl and the mouse wheel zoom, dragging moves the photo, and O hides the outlines.
              </Text>
              <LabelEditor
                src={urlOf(shown.id, shown.blob)}
                width={shown.width}
                height={shown.height}
                cards={labelCards}
                colorOf={(l) => {
                  const c = cardOf(l.id!);
                  return c ? `var(--mantine-color-${STATUS_COLOR[statusOf(c)]}-6)` : 'var(--mantine-color-gray-5)';
                }}
                busy={(l) => {
                  const c = cardOf(l.id!);
                  return !!c && statusOf(c) === 'pending';
                }}
                numberOf={(c) => Number(c.id)}
                selected={selected === null ? null : String(selected)}
                onSelect={(id) => setSelected(id === null ? null : Number(id))}
                editable={false}
                highlighted={rowHover === null ? null : String(rowHover)}
                panel={(id) => {
                  const c = cardOf(id);
                  return c ? <ScanCardPanel c={c} src={urlOf(cutKey(shown.id, c), c.crop)} checking={checkingShown} renaming={false} /> : null;
                }}
              />
              <ScanTable photo={shown} urlOf={urlOf} selected={selected} onSelect={setSelected} onHover={setRowHover} checking={checkingShown} renaming={new Set()} />
            </>
          ) : (
            <Image src={urlOf(shown.id, shown.blob)} radius="sm" alt={shown.name} />
          )}
        </Stack>
      )}
    </Stack>
  );
}
