import { Alert, Badge, Box, Button, Checkbox, Group, Image, Modal, Paper, ScrollArea, SimpleGrid, Stack, Text, UnstyledButton } from '@mantine/core';
import { IconChevronDown, IconChevronRight, IconInfoCircle } from '@tabler/icons-react';
import { memo, useMemo, useState } from 'react';
import { finishLabel, isShiny } from '@/lib/format';
import { cardFinish, cardStatus, chosenPrint, type CardStatus } from '../scan-export';
import { thumbKey } from '../scan-pictures';
import type { StoredCard, StoredPhoto } from '../scan-session';
import { usePicture } from './pictures';
import { plural } from './PhotoStrip';
import { cutKey, Cutout, STATUS_COLOR, STATUS_LABEL } from './ScanCardParts';

/** A card's key in the export (scan-export.ts toExportItems): its photo's id and its number. */
export const exportKey = (photoId: string, n: number) => `${photoId}:${n}`;

/** Up to this many photos, their cards show at once; past it, each photo's list opens on demand. */
const OPEN_UP_TO = 2;

/** A status that needs nothing more: sure, or checked by the user. */
const isSure = (s: CardStatus) => s === 'sure' || s === 'user';
const toReview = (s: CardStatus) => s === 'review' || s === 'unknown';

interface Row {
  p: StoredPhoto;
  cards: { c: StoredCard; key: string; status: CardStatus }[];
}

export interface ScanExportChoiceProps {
  opened: boolean;
  photos: readonly StoredPhoto[];
  /** The check runs on this page: a card still to check is "being read". */
  checking: boolean;
  /** The cards left out (exportKey), kept while the page is open. */
  excluded: ReadonlySet<string>;
  onExclude: (excluded: ReadonlySet<string>) => void;
  siteLabel: string;
  /** The next step is getting ready (the cards in another language looked up on the site). */
  busy?: boolean;
  /** The cards chosen (exportKey), in photo order. */
  onNext: (keys: string[]) => void;
  /** Go to the next card to review, the dialog closed. */
  onReview: () => void;
  onClose: () => void;
}

/**
 * Before the export: which photos and cards go. Every card not added yet is listed by photo; a photo's box takes or
 * leaves all of its cards, each card its own. "All", "None" and "Only the sure ones" choose at once. What's left out
 * stays left out while the page is open (`excluded`). The cards still being read or to review among those chosen are
 * said under the list, with "Review first".
 */
export function ScanExportChoice({ opened, photos, checking, excluded, onExclude, siteLabel, busy, onNext, onReview, onClose }: ScanExportChoiceProps) {
  // Only while open: the page draws again often during a scan.
  const rows = useMemo<Row[]>(
    () =>
      opened
        ? photos
            .map((p) => ({
              p,
              cards: p.cards.filter((c) => !c.sentAt && chosenPrint(c)).map((c) => ({ c, key: exportKey(p.id, c.n), status: cardStatus(c, { checking }) })),
            }))
            .filter((r) => r.cards.length > 0)
        : [],
    [opened, photos, checking],
  );
  const all = useMemo(() => rows.flatMap((r) => r.cards), [rows]);
  const chosen = all.filter((x) => !excluded.has(x.key));
  const sent = photos.reduce((s, p) => s + p.cards.filter((c) => c.sentAt).length, 0);
  const sureCount = all.filter((x) => isSure(x.status)).length;
  const chosenReview = chosen.filter((x) => toReview(x.status)).length;
  const chosenPending = chosen.filter((x) => x.status === 'pending').length;
  const chosenPhotos = rows.filter((r) => r.cards.some((x) => !excluded.has(x.key))).length;
  /** Photos whose cards are listed (the first ones open when there are few). */
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const isOpen = (id: string) => rows.length <= OPEN_UP_TO || open.has(id);
  const toggleOpen = (id: string) => setOpen((o) => (o.has(id) ? new Set([...o].filter((x) => x !== id)) : new Set([...o, id])));

  /** Takes (`take`) or leaves these cards, the others as they were. */
  const set = (keys: readonly string[], take: boolean) => {
    const next = new Set(excluded);
    for (const k of keys) {
      if (take) next.delete(k);
      else next.add(k);
    }
    onExclude(next);
  };

  return (
    <Modal opened={opened} onClose={onClose} size="xl" title={`Which cards to add to ${siteLabel}?`}>
      <Stack gap="sm">
        <Group gap="xs">
          <Button size="xs" variant="default" onClick={() => onExclude(new Set())} disabled={chosen.length === all.length}>
            All ({all.length})
          </Button>
          <Button size="xs" variant="default" onClick={() => set(all.map((x) => x.key), false)} disabled={!chosen.length}>
            None
          </Button>
          <Button size="xs" variant="default" onClick={() => onExclude(new Set(all.filter((x) => !isSure(x.status)).map((x) => x.key)))} disabled={!sureCount}>
            Only the sure ones ({sureCount})
          </Button>
          <Text size="xs" c="dimmed">
            Sure: green, or blue (checked by you).
          </Text>
        </Group>
        <Text size="sm">
          {chosen.length === all.length ? `All ${plural(all.length, 'card')}` : `${chosen.length} of ${plural(all.length, 'card')}`} chosen
          {chosenPhotos ? `, from ${plural(chosenPhotos, 'photo')}` : ''}.
          {sent ? (
            <Text span size="sm" c="dimmed">
              {' '}
              {plural(sent, 'card')} already added {sent === 1 ? 'isn’t' : 'aren’t'} listed.
            </Text>
          ) : null}
        </Text>
        <ScrollArea.Autosize mah="calc(100dvh - 380px)" type="auto" offsetScrollbars>
          <Stack gap="xs">
            {rows.map((r) => (
              <PhotoChoice key={r.p.id} row={r} excluded={excluded} open={isOpen(r.p.id)} canFold={rows.length > OPEN_UP_TO} onToggleOpen={toggleOpen} onSet={set} />
            ))}
          </Stack>
        </ScrollArea.Autosize>
        {(chosenPending > 0 || chosenReview > 0) && (
          <Alert color="orange" variant="light" icon={<IconInfoCircle size={18} />} p="xs">
            <Stack gap={4}>
              {chosenPending > 0 && (
                <Text size="sm">
                  {plural(chosenPending, 'chosen card')} {chosenPending === 1 ? 'is' : 'are'} still being read: {chosenPending === 1 ? 'its' : 'their'} print and language may still change. Added now,{' '}
                  {chosenPending === 1 ? 'it goes as it is' : 'they go as they are'}.
                </Text>
              )}
              {chosenReview > 0 && (
                <Text size="sm">
                  {plural(chosenReview, 'chosen card')} {chosenReview === 1 ? 'needs' : 'need'} a look (orange or red): the card or its print may be wrong.
                </Text>
              )}
            </Stack>
          </Alert>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Cancel
          </Button>
          {chosenReview > 0 && (
            <Button variant="default" onClick={onReview}>
              Review first
            </Button>
          )}
          <Button onClick={() => onNext(chosen.map((x) => x.key))} disabled={!chosen.length} loading={busy}>
            Continue with {plural(chosen.length, 'card')}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

/** How many of a photo's cards are chosen: "All 14 cards", "Both cards", "3 of 14 cards", "None of its 2 cards". */
export function chosenWords(taken: number, of: number): string {
  if (!taken) return of === 1 ? 'Its card is left out' : `None of its ${of} cards`;
  if (taken === of) return of === 1 ? 'Its card' : of === 2 ? 'Both cards' : `All ${of} cards`;
  return `${taken} of ${of} cards`;
}

/** One photo: its box (all its cards), thumbnail, name and counts, and its cards when open. */
const PhotoChoice = memo(function PhotoChoice({
  row,
  excluded,
  open,
  canFold,
  onToggleOpen,
  onSet,
}: {
  row: Row;
  excluded: ReadonlySet<string>;
  open: boolean;
  canFold: boolean;
  onToggleOpen: (id: string) => void;
  onSet: (keys: readonly string[], take: boolean) => void;
}) {
  const { p, cards } = row;
  const thumb = usePicture(p.thumb ? thumbKey(p.id) : null);
  const taken = cards.filter((x) => !excluded.has(x.key)).length;
  const review = cards.filter((x) => toReview(x.status)).length;
  const keys = cards.map((x) => x.key);
  return (
    <Paper withBorder p="xs" radius="md">
      <Stack gap="xs">
        <Group gap="sm" wrap="nowrap">
          <Checkbox
            checked={taken === cards.length}
            indeterminate={taken > 0 && taken < cards.length}
            onChange={(e) => onSet(keys, e.currentTarget.checked)}
            aria-label={`Every card of ${p.name}`}
          />
          {thumb ? (
            <Image src={thumb} h={42} w={56} fit="cover" radius={3} alt="" decoding="async" />
          ) : (
            <Box w={56} h={42} bg="var(--mantine-color-default-hover)" style={{ borderRadius: 3, flexShrink: 0 }} />
          )}
          <UnstyledButton onClick={() => canFold && onToggleOpen(p.id)} style={{ flex: 1, minWidth: 0, cursor: canFold ? 'pointer' : 'default' }}>
            <Text size="sm" fw={500} truncate>
              {p.name}
            </Text>
            <Text size="xs" c="dimmed">
              {chosenWords(taken, cards.length)}
              {review ? ` · ${review} to review` : ''}
            </Text>
          </UnstyledButton>
          {canFold && (
            <Button size="compact-xs" variant="subtle" onClick={() => onToggleOpen(p.id)} rightSection={open ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}>
              {open ? 'Hide its cards' : 'Show its cards'}
            </Button>
          )}
        </Group>
        {open && (
          <SimpleGrid cols={{ base: 1, sm: 2, md: 3 }} spacing="xs" verticalSpacing={6}>
            {cards.map((x) => (
              <CardChoice key={x.key} photoId={p.id} c={x.c} status={x.status} taken={!excluded.has(x.key)} onSet={(take) => onSet([x.key], take)} />
            ))}
          </SimpleGrid>
        )}
      </Stack>
    </Paper>
  );
});

/** One card: its box, its number in its colour, its cut-out, and what it's taken for. */
function CardChoice({ photoId, c, status, taken, onSet }: { photoId: string; c: StoredCard; status: CardStatus; taken: boolean; onSet: (take: boolean) => void }) {
  const src = usePicture(cutKey(photoId, c));
  const print = chosenPrint(c);
  const finish = cardFinish(c);
  return (
    <Checkbox
      checked={taken}
      onChange={(e) => onSet(e.currentTarget.checked)}
      styles={{ body: { alignItems: 'center' }, labelWrapper: { minWidth: 0 } }}
      label={
        <Group gap={6} wrap="nowrap" style={{ minWidth: 0 }}>
          <Badge color={STATUS_COLOR[status]} variant="filled" size="sm" circle title={STATUS_LABEL[status]} style={{ flexShrink: 0 }}>
            {c.n}
          </Badge>
          <Box style={{ flexShrink: 0 }}>
            <Cutout c={c} src={src} w={26} radius={2} />
          </Box>
          <Stack gap={0} style={{ minWidth: 0 }}>
            <Text size="xs" fw={500} truncate>
              {print?.name ?? 'Not recognized'}
            </Text>
            <Text size="xs" c="dimmed" truncate>
              {print ? `${print.set.toUpperCase()} #${print.cn}` : ''}
              {isShiny(finish) ? ` · ${finishLabel(finish)}` : ''}
            </Text>
          </Stack>
        </Group>
      }
    />
  );
}