import { Alert, Badge, Box, Button, Checkbox, Group, Image, Modal, Paper, ScrollArea, SimpleGrid, Stack, Text, UnstyledButton } from '@mantine/core';
import { IconChevronDown, IconChevronRight, IconInfoCircle } from '@tabler/icons-react';
import { memo, useMemo, useState } from 'react';
import { finishLabel, isShiny } from '@/lib/format';
import { cardFinish, cardStatus, choose, chosenPrint, isChosen, type CardStatus, type ExportChoice } from '../scan-export';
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

/** A card listed: its key, its status, and whether it was added already (it's left out unless chosen again). */
interface Listed {
  c: StoredCard;
  key: string;
  status: CardStatus;
  sent: boolean;
}

interface Row {
  p: StoredPhoto;
  cards: Listed[];
}

export interface ScanExportChoiceProps {
  opened: boolean;
  photos: readonly StoredPhoto[];
  /** The check runs on this page: a card still to check is "being read". */
  checking: boolean;
  /** The cards left out and those added already chosen again, kept while the page is open. */
  choice: ExportChoice;
  onChoice: (choice: ExportChoice) => void;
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
 * Before the export: which photos and cards go. Every card is listed by photo; those not added yet are taken unless
 * left out, those already added only when chosen again (they're added once more). A photo's box takes or leaves its
 * cards not added yet (all of them when every one was added), each card its own box. "All not added yet", "None", "Only
 * the sure ones" and "Those already added too" choose at once. The choice stays while the page is open. The cards
 * still being read, to review or added already among those chosen are said under the list.
 */
export function ScanExportChoice({ opened, photos, checking, choice, onChoice, siteLabel, busy, onNext, onReview, onClose }: ScanExportChoiceProps) {
  // Only while open: the page draws again often during a scan.
  const rows = useMemo<Row[]>(
    () =>
      opened
        ? photos
            .map((p) => ({
              p,
              cards: p.cards.filter((c) => chosenPrint(c)).map((c) => ({ c, key: exportKey(p.id, c.n), status: cardStatus(c, { checking }), sent: !!c.sentAt })),
            }))
            .filter((r) => r.cards.length > 0)
        : [],
    [opened, photos, checking],
  );
  const all = useMemo(() => rows.flatMap((r) => r.cards), [rows]);
  const taken = (x: Listed) => isChosen(choice, x.key, x.sent);
  const fresh = all.filter((x) => !x.sent);
  const added = all.filter((x) => x.sent);
  const chosen = all.filter(taken);
  const chosenNew = chosen.filter((x) => !x.sent).length;
  const chosenAgain = chosen.length - chosenNew;
  const sureNew = fresh.filter((x) => isSure(x.status));
  const chosenReview = chosen.filter((x) => toReview(x.status)).length;
  const chosenPending = chosen.filter((x) => x.status === 'pending').length;
  const chosenPhotos = rows.filter((r) => r.cards.some(taken)).length;
  /** Photos whose cards are listed (the first ones open when there are few). */
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const isOpen = (id: string) => rows.length <= OPEN_UP_TO || open.has(id);
  const toggleOpen = (id: string) => setOpen((o) => (o.has(id) ? new Set([...o].filter((x) => x !== id)) : new Set([...o, id])));
  const set = (cards: readonly Listed[], take: boolean) => onChoice(choose(choice, cards, take));
  const allAgain = added.length > 0 && chosenAgain === added.length;

  return (
    <Modal opened={opened} onClose={onClose} size="xl" title={`Which cards to add to ${siteLabel}?`}>
      <Stack gap="sm">
        <Group gap="xs">
          <Button size="xs" variant="default" onClick={() => onChoice({ excluded: new Set(), again: new Set() })} disabled={!fresh.length || (chosenNew === fresh.length && !chosenAgain)}>
            {added.length ? 'All not added yet' : 'All'} ({fresh.length})
          </Button>
          <Button size="xs" variant="default" onClick={() => onChoice({ excluded: new Set(fresh.map((x) => x.key)), again: new Set() })} disabled={!chosen.length}>
            None
          </Button>
          <Button
            size="xs"
            variant="default"
            onClick={() => onChoice({ excluded: new Set(fresh.filter((x) => !isSure(x.status)).map((x) => x.key)), again: new Set() })}
            disabled={!sureNew.length}
          >
            Only the sure ones ({sureNew.length})
          </Button>
          {added.length > 0 && (
            <Button size="xs" variant={allAgain ? 'light' : 'default'} color="teal" onClick={() => set(added, !allAgain)}>
              {allAgain ? 'Leave out those already added' : `Those already added too (${added.length})`}
            </Button>
          )}
        </Group>
        <Text size="xs" c="dimmed">
          Sure: green, or blue (checked by you).{added.length ? ' A card already added is left out unless you tick it: it would be added again.' : ''}
        </Text>
        <Text size="sm">
          {chosen.length === all.length ? `All ${plural(all.length, 'card')}` : `${chosen.length} of ${plural(all.length, 'card')}`} chosen
          {chosenPhotos ? `, from ${plural(chosenPhotos, 'photo')}` : ''}
          {chosenAgain ? ` (${chosenAgain} of them already added)` : ''}.
          {added.length > chosenAgain ? (
            <Text span size="sm" c="dimmed">
              {' '}
              {plural(added.length, 'card')} already added.
            </Text>
          ) : null}
        </Text>
        <ScrollArea.Autosize mah="calc(100dvh - 400px)" type="auto" offsetScrollbars>
          <Stack gap="xs">
            {rows.map((r) => (
              <PhotoChoice key={r.p.id} row={r} choice={choice} open={isOpen(r.p.id)} canFold={rows.length > OPEN_UP_TO} onToggleOpen={toggleOpen} onSet={set} />
            ))}
          </Stack>
        </ScrollArea.Autosize>
        {(chosenPending > 0 || chosenReview > 0 || chosenAgain > 0) && (
          <Alert color="orange" variant="light" icon={<IconInfoCircle size={18} />} p="xs">
            <Stack gap={4}>
              {chosenAgain > 0 && (
                <Text size="sm">
                  {plural(chosenAgain, 'chosen card')} {chosenAgain === 1 ? 'was' : 'were'} already added to {siteLabel}: {chosenAgain === 1 ? 'it' : 'they'} will be added again, as{' '}
                  {chosenAgain === 1 ? 'one more copy' : 'more copies'}.
                </Text>
              )}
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

/**
 * One photo: its box, thumbnail, name and counts, and its cards when open. Its box takes or leaves its cards not added
 * yet, or all of them when every one was added (a card added already joins only by its own box, or "Those already
 * added too").
 */
const PhotoChoice = memo(function PhotoChoice({
  row,
  choice,
  open,
  canFold,
  onToggleOpen,
  onSet,
}: {
  row: Row;
  choice: ExportChoice;
  open: boolean;
  canFold: boolean;
  onToggleOpen: (id: string) => void;
  onSet: (cards: readonly Listed[], take: boolean) => void;
}) {
  const { p, cards } = row;
  const thumb = usePicture(p.thumb ? thumbKey(p.id) : null);
  const taken = cards.filter((x) => isChosen(choice, x.key, x.sent)).length;
  const review = cards.filter((x) => toReview(x.status)).length;
  const sent = cards.filter((x) => x.sent).length;
  const boxed = sent < cards.length ? cards.filter((x) => !x.sent) : cards;
  const boxedTaken = boxed.filter((x) => isChosen(choice, x.key, x.sent)).length;
  return (
    <Paper withBorder p="xs" radius="md">
      <Stack gap="xs">
        <Group gap="sm" wrap="nowrap">
          <Checkbox
            checked={boxedTaken === boxed.length}
            indeterminate={boxedTaken > 0 && boxedTaken < boxed.length}
            onChange={(e) => onSet(boxed, e.currentTarget.checked)}
            aria-label={sent < cards.length ? `Every card of ${p.name} not added yet` : `Every card of ${p.name}`}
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
              {sent ? ` · ${sent === cards.length ? (sent === 1 ? 'added already' : 'all added already') : `${sent} added already`}` : ''}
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
              <CardChoice key={x.key} photoId={p.id} x={x} taken={isChosen(choice, x.key, x.sent)} onSet={(take) => onSet([x], take)} />
            ))}
          </SimpleGrid>
        )}
      </Stack>
    </Paper>
  );
});

/** One card: its box, its number in its colour, its cut-out, what it's taken for, and "Added" when it was. */
function CardChoice({ photoId, x, taken, onSet }: { photoId: string; x: Listed; taken: boolean; onSet: (take: boolean) => void }) {
  const { c, status } = x;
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
            <Group gap={4} wrap="nowrap">
              <Text size="xs" c="dimmed" truncate>
                {print ? `${print.set.toUpperCase()} #${print.cn}` : ''}
                {isShiny(finish) ? ` · ${finishLabel(finish)}` : ''}
              </Text>
              {x.sent && (
                <Badge size="xs" color="teal" variant="light" style={{ flexShrink: 0 }} title={c.sentAt ? `Added ${new Date(c.sentAt).toLocaleDateString()}` : undefined}>
                  Added
                </Badge>
              )}
            </Group>
          </Stack>
        </Group>
      }
    />
  );
}
