import { Group, Stack, Table, Text, Tooltip } from '@mantine/core';
import { memo } from 'react';
import { scryfallImage } from '@/lib/f2f/links';
import { CardThumb } from '@/lib/ui/CardThumb';
import { cardFinish, shownPrint, type CardStatus } from '../scan-export';
import type { StoredCard, StoredPhoto } from '../scan-session';
import { CardName, CardNumber, cutKey, Cutout, DeleteCard, FinishSelect, LangPrintNote, LanguageSelect, PrintHow, STATUS_COLOR, statusWhy, type CardChange, type CardLook, type Checking } from './ScanCardParts';

export interface ScanTableProps {
  photo: StoredPhoto;
  /** Address of a picture, made once per key (useBlobUrls). */
  urlOf: (key: string, b: Blob) => string;
  /** Each card's status and whether it's being worked on, by number (ShownPhoto). */
  looks: ReadonlyMap<number, CardLook>;
  selected: number | null;
  onSelect: (n: number | null) => void;
  /** The row under the pointer (its card is tinted on the photo). */
  onHover?: (n: number | null) => void;
  /** Without these the table is read-only (the tab watching another tab's scan). */
  onEdit?: (n: number, change: CardChange) => void;
  /** Deletes the card (not a card, or found twice): its row and outline go. */
  onDelete?: (n: number) => void;
  onPickPrint?: (n: number) => void;
  /** The check: running on this photo's cards now, waiting for its turn, or off. */
  checking: Checking;
}

/**
 * One row per card of a photo: its cut-out, the card it's taken for, how its print and language were found, its finish.
 * A row draws again only when its card, status or selection changes (the handlers take the card's number and stay the
 * same): a photo's table of many cards, each with two fields, took most of the page's time on every change.
 */
export const ScanTable = memo(function ScanTable({ photo, urlOf, looks, selected, onSelect, onHover, onEdit, onDelete, onPickPrint, checking }: ScanTableProps) {
  if (!photo.cards.length) return <Text size="sm">{photo.status === 'named' ? (onEdit ? 'No card found in this photo: add one with “Add a missed card”.' : 'No card found in this photo.') : null}</Text>;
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
          {onDelete && <Table.Th />}
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody onMouseLeave={() => onHover?.(null)}>
        {photo.cards.map((c) => {
          const look = looks.get(c.n);
          return (
            <ScanRow
              key={c.n}
              c={c}
              src={urlOf(cutKey(photo.id, c), c.crop)}
              status={look?.status ?? 'pending'}
              busy={!!look?.busy}
              selected={selected === c.n}
              onSelect={onSelect}
              onHover={onHover}
              onEdit={onEdit}
              onDelete={onDelete}
              onPickPrint={onPickPrint}
              checking={checking}
            />
          );
        })}
      </Table.Tbody>
    </Table>
  );
});

interface ScanRowProps {
  c: StoredCard;
  src: string;
  status: CardStatus;
  /** Being checked or named again: a ring around its number. */
  busy: boolean;
  selected: boolean;
  onSelect: (n: number | null) => void;
  onHover?: (n: number | null) => void;
  onEdit?: (n: number, change: CardChange) => void;
  onDelete?: (n: number) => void;
  onPickPrint?: (n: number) => void;
  checking: Checking;
}

const ScanRow = memo(function ScanRow({ c, src, status, busy, selected, onSelect, onHover, onEdit, onDelete, onPickPrint, checking }: ScanRowProps) {
  // Its print in its language when Scryfall has it.
  const print = shownPrint(c);
  const face = print?.back ? 'back' : 'front';
  const edit = onEdit && ((change: CardChange) => onEdit(c.n, change));
  return (
    <Table.Tr onClick={() => onSelect(selected ? null : c.n)} onMouseEnter={onHover && (() => onHover(c.n))} bg={selected ? 'var(--mantine-color-blue-light)' : undefined} style={{ cursor: 'pointer' }}>
      <Table.Td>
        <Tooltip label={statusWhy(c, status)}>
          <div>
            <CardNumber n={c.n} color={STATUS_COLOR[status]} busy={busy} />
          </div>
        </Tooltip>
      </Table.Td>
      <Table.Td>
        <Cutout c={c} src={src} w={48} zoom />
      </Table.Td>
      <Table.Td>
        <Group gap="xs" wrap="nowrap">
          <CardThumb alt={print?.name ?? ''} small={print ? scryfallImage(print.scryfallId, 'small', face) : null} large={print ? scryfallImage(print.scryfallId, 'normal', face) : null} finish={cardFinish(c)} />
          <CardName c={c} />
        </Group>
      </Table.Td>
      <Table.Td onClick={(e) => e.stopPropagation()}>
        <PrintHow c={c} checking={checking} onPickPrint={onPickPrint && (() => onPickPrint(c.n))} />
      </Table.Td>
      <Table.Td onClick={(e) => e.stopPropagation()}>
        <Stack gap={2}>
          <LanguageSelect c={c} onEdit={edit} />
          <LangPrintNote c={c} />
        </Stack>
      </Table.Td>
      <Table.Td onClick={(e) => e.stopPropagation()}>
        <FinishSelect c={c} onEdit={edit} />
      </Table.Td>
      {onDelete && (
        <Table.Td onClick={(e) => e.stopPropagation()}>
          <DeleteCard onDelete={() => onDelete(c.n)} />
        </Table.Td>
      )}
    </Table.Tr>
  );
});
