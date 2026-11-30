import { ActionIcon, Badge, Box, Button, Group, Image, Loader, Select, Stack, Table, Text, Tooltip } from '@mantine/core';
import { IconArrowBackUp, IconTrash } from '@tabler/icons-react';
import { LANGUAGE_LABELS } from '@/lib/cards/languages';
import type { Finish } from '@/lib/cards/types';
import { scryfallImage } from '@/lib/f2f/links';
import { finishLabel } from '@/lib/format';
import { CardThumb } from '@/lib/ui/CardThumb';
import { cardFinish, cardLang, cardStatus, chosenPrint, finishesOf, listed, nameDoubt, printDoubt, sameArtPrints, type CardStatus } from '../scan-export';
import { needsCheck } from '../scan-queue';
import type { StoredCard, StoredPhoto } from '../scan-session';

export const STATUS_COLOR: Record<CardStatus, string> = { pending: 'violet', sure: 'green', review: 'orange', unknown: 'red', user: 'blue' };
export const STATUS_LABEL: Record<CardStatus, string> = { pending: 'Being checked', sure: 'Sure', review: 'To review', unknown: 'Not recognized', user: 'Corrected by you' };

/** A card's number in its colour; a spinning ring around it while the card is being checked or named again. */
export function CardNumber({ n, color, busy }: { n: number; color: string; busy: boolean }) {
  return (
    <Box pos="relative" w={34} h={34} style={{ display: 'grid', placeItems: 'center' }}>
      {busy && <Loader size={34} color="violet" pos="absolute" top={0} left={0} />}
      <Badge color={color} variant="filled" size="lg" circle>
        {n}
      </Badge>
    </Box>
  );
}

const LANGUAGES = Object.entries(LANGUAGE_LABELS).map(([value, label]) => ({ value, label }));

/** How the card's print was found, and the text behind it. */
/** Why a decided print still needs a look, for its row. */
const DOUBT_DETAIL = {
  picture: 'Chosen from the picture only: its bottom line couldn’t be read, and its prints look alike. It’s usually right: check the set symbol, the bottom line and any stamp.',
  twin: 'A promo-stamped or The List version of this print looks the same in the photo: check for a stamp in the art or the List’s icon at the bottom left.',
  small: 'The card is small in the photo, so its bottom line may be misread: check its set symbol and bottom line, or take a closer photo.',
};

function printHow(c: StoredCard, checking: 'now' | 'waiting' | 'off'): { text: string; color?: string; detail?: string } {
  if (c.edit?.print) return { text: 'Picked by you', color: 'blue' };
  const p = c.check?.print;
  const read = p?.read?.text ? `Read: “${p.read.text.slice(-60)}”` : undefined;
  const doubt = printDoubt(c);
  if (doubt) return { text: 'Unsure: check the print', color: 'orange', detail: DOUBT_DETAIL[doubt] };
  if (p) {
    switch (p.how) {
      case 'only print':
        return { text: 'Only print with this artwork' };
      case 'read':
        return { text: 'Read on the card', detail: read };
      case 'read + checked':
        return { text: 'Read, then compared', detail: read };
      case 'checked':
      case 'checked: kept':
        return { text: 'Compared with the prints', detail: p.margin !== undefined ? `Lead ${p.margin.toFixed(3)}` : undefined };
      case 'unsure':
        return { text: 'Unsure: pick the print', color: 'orange', detail: read };
      default:
        return { text: 'Best match', detail: read };
    }
  }
  if (sameArtPrints(c).length < 2) return { text: 'Only print with this artwork' };
  if (!needsCheck(c)) return { text: 'Best match' };
  return checking === 'now' ? { text: 'Checking…', color: 'dimmed' } : checking === 'waiting' ? { text: 'Waiting for its check', color: 'dimmed' } : { text: 'Not checked', color: 'orange' };
}

/** Why a card has its colour, for its number's tooltip: what's wrong when it's orange or red. */
function statusWhy(c: StoredCard, status: CardStatus, doubt: ReturnType<typeof nameDoubt>): string {
  if (status === 'unknown') return 'Not recognized: probably not this card';
  if (status !== 'review') return STATUS_LABEL[status];
  if (doubt) return 'To review: not sure it’s this card';
  if (c.check?.name?.how === 'name line') return 'To review: its name was read on the card, check it';
  return 'To review: its print isn’t sure';
}

/** The card's name in doubt: what the photo looks like, the other close cards, and what to do. */
function doubtDetail(name: string | undefined, doubt: NonNullable<ReturnType<typeof nameDoubt>>): string {
  const also = doubt.others.slice(0, 3).map((h) => h.name);
  const close = also.length ? ` Also close: ${also.join(', ')}.` : '';
  return doubt.level === 'unknown'
    ? `Nothing matches this card well: the closest is ${name ?? '?'}.${close} Pick the right one in “Pick card or print”.`
    : `The photo looks most like ${name ?? '?'}, but not clearly.${close} If it’s another card, pick it in “Pick card or print”.`;
}

/** What the check read to name the card, and what the picture alone matched. */
function nameReadDetail(c: StoredCard): string {
  const n = c.check?.name;
  if (!n) return '';
  const pictured = (c.result.more ?? c.result.candidates)[0]?.name;
  const what = n.how === 'code' ? `Set code and number read: “${n.read.slice(-60)}”` : `Name read: “${n.read}” (check it)`;
  return pictured ? `${what}. The picture alone matched ${pictured}.` : what;
}

function langHow(c: StoredCard): string | undefined {
  if (c.edit?.lang) return 'Set by you';
  const l = c.check?.language;
  if (!l) return undefined;
  if (l.how === 'nothing read') return 'Nothing readable: English by default';
  if (l.how.startsWith('words')) return 'From the card’s words';
  if (l.how.startsWith('script')) return 'From the card’s script';
  if (l.how.startsWith('code')) return 'From the bottom line’s language code';
  if (l.how === 'name') return 'From the card’s name';
  return l.how;
}

export interface ScanTableProps {
  photo: StoredPhoto;
  /** Object URL of a Blob (made once per Blob). */
  urlOf: (b: Blob) => string;
  selected: number | null;
  onSelect: (n: number | null) => void;
  onEdit: (n: number, change: (c: StoredCard) => StoredCard) => void;
  onPickPrint: (n: number) => void;
  /** The check: running on this photo's cards now, waiting for its turn, or off. */
  checking: 'now' | 'waiting' | 'off';
  /** Cards being named again (a moved outline). */
  renaming: ReadonlySet<number>;
}

/** One row per card of a photo: its cut-out, the card it's taken for, how its print and language were found, its finish. */
export function ScanTable({ photo, urlOf, selected, onSelect, onEdit, onPickPrint, checking, renaming }: ScanTableProps) {
  if (!photo.cards.length) return <Text size="sm">{photo.status === 'named' ? 'No card found in this photo: add one with “Add a missed card”.' : null}</Text>;
  return (
    <Table striped highlightOnHover verticalSpacing={4} fz="sm">
      <Table.Thead>
        <Table.Tr>
          <Table.Th>#</Table.Th>
          <Table.Th>Photo</Table.Th>
          <Table.Th>Card</Table.Th>
          <Table.Th>Print</Table.Th>
          <Table.Th>Language</Table.Th>
          <Table.Th>Finish</Table.Th>
          <Table.Th />
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {photo.cards.map((c) => {
          const print = chosenPrint(c);
          const status = cardStatus(c, { checking: checking !== 'off' });
          const on = listed(c);
          const how = printHow(c, checking);
          const finishes = finishesOf(print);
          const lh = langHow(c);
          const doubt = on ? nameDoubt(c) : null;
          const pic = print ? scryfallImage(print.scryfallId, 'small', print.back ? 'back' : 'front') : null;
          return (
            <Table.Tr key={c.n} onClick={() => onSelect(selected === c.n ? null : c.n)} bg={selected === c.n ? 'var(--mantine-color-blue-light)' : undefined} style={{ cursor: 'pointer', opacity: on ? 1 : 0.45 }}>
              <Table.Td>
                <Tooltip label={on ? statusWhy(c, status, doubt) : 'Not a card: left out'}>
                  <div>
                    <CardNumber n={c.n} color={on ? STATUS_COLOR[status] : 'gray'} busy={on && (status === 'pending' || renaming.has(c.n))} />
                  </div>
                </Tooltip>
              </Table.Td>
              <Table.Td>
                <Image src={urlOf(c.crop)} w={48} radius={3} alt={`Card ${c.n}`} />
              </Table.Td>
              <Table.Td>
                <Group gap="xs" wrap="nowrap">
                  <CardThumb alt={print?.name ?? ''} small={pic} large={print ? scryfallImage(print.scryfallId, 'normal', print.back ? 'back' : 'front') : null} />
                  <Stack gap={0}>
                    <Text size="sm" fw={600} td={on ? undefined : 'line-through'}>
                      {print?.name ?? 'Not recognized'}
                    </Text>
                    {print && (
                      <Text size="xs" c="dimmed">
                        {print.setName} · {print.set.toUpperCase()} #{print.cn}
                      </Text>
                    )}
                    {doubt && (
                      <Tooltip label={doubtDetail(print?.name, doubt)} multiline w={340}>
                        <Text size="xs" c={doubt.level === 'unknown' ? 'red' : 'orange'}>
                          {doubt.level === 'unknown' ? 'Probably not this card' : 'Not sure it’s this card'}
                        </Text>
                      </Tooltip>
                    )}
                    {c.check?.name && !c.edit?.print && (
                      <Tooltip label={nameReadDetail(c)} multiline w={320}>
                        <Text size="xs" c={c.check.name.how === 'code' ? undefined : 'orange'}>
                          Name read on the card
                        </Text>
                      </Tooltip>
                    )}
                    {c.sentAt && (
                      <Badge size="xs" color="teal" variant="light">
                        Sent
                      </Badge>
                    )}
                  </Stack>
                </Group>
              </Table.Td>
              <Table.Td onClick={(e) => e.stopPropagation()}>
                <Stack gap={2} align="flex-start">
                  <Tooltip label={how.detail} disabled={!how.detail} multiline w={320}>
                    <Text size="xs" c={how.color}>
                      {how.text}
                    </Text>
                  </Tooltip>
                  <Button size="compact-xs" variant="light" onClick={() => onPickPrint(c.n)} disabled={!on}>
                    {doubt ? 'Pick card or print' : sameArtPrints(c).length > 1 ? `Pick print (${sameArtPrints(c).length} with this art)` : 'Pick print'}
                  </Button>
                </Stack>
              </Table.Td>
              <Table.Td onClick={(e) => e.stopPropagation()}>
                <Tooltip label={lh} disabled={!lh}>
                  <Select
                    size="xs"
                    w={150}
                    data={LANGUAGES}
                    value={cardLang(c)}
                    allowDeselect={false}
                    searchable
                    disabled={!on}
                    onChange={(v) => v && onEdit(c.n, (x) => ({ ...x, edit: { ...x.edit, lang: v } }))}
                    comboboxProps={{ withinPortal: true }}
                  />
                </Tooltip>
              </Table.Td>
              <Table.Td onClick={(e) => e.stopPropagation()}>
                <Select
                  size="xs"
                  w={110}
                  data={finishes.map((f) => ({ value: f, label: finishLabel(f) }))}
                  value={cardFinish(c)}
                  allowDeselect={false}
                  disabled={!on || finishes.length < 2}
                  onChange={(v) => v && onEdit(c.n, (x) => ({ ...x, edit: { ...x.edit, finish: v as Finish } }))}
                  comboboxProps={{ withinPortal: true }}
                />
              </Table.Td>
              <Table.Td onClick={(e) => e.stopPropagation()}>
                <Tooltip label={on ? 'Not a card: leave it out' : 'Put it back in the list'}>
                  <ActionIcon variant="subtle" color={on ? 'red' : 'gray'} onClick={() => onEdit(c.n, (x) => ({ ...x, edit: { ...x.edit, removed: on ? true : undefined } }))} aria-label={on ? 'Not a card' : 'Put back'}>
                    {on ? <IconTrash size={16} /> : <IconArrowBackUp size={16} />}
                  </ActionIcon>
                </Tooltip>
              </Table.Td>
            </Table.Tr>
          );
        })}
      </Table.Tbody>
    </Table>
  );
}
