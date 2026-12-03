import { Group, Stack, Table, Text, Tooltip } from '@mantine/core';
import { scryfallImage } from '@/lib/f2f/links';
import { CardThumb } from '@/lib/ui/CardThumb';
import { cardFinish, cardStatus, shownPrint } from '../scan-export';
import type { StoredCard, StoredPhoto } from '../scan-session';
import { CardName, CardNumber, cutKey, Cutout, DeleteCard, FinishSelect, LangPrintNote, LanguageSelect, PrintHow, STATUS_COLOR, statusWhy, type CardChange, type Checking } from './ScanCardParts';

export interface ScanTableProps {
  photo: StoredPhoto;
  /** Address of a picture, made once per key (useBlobUrls). */
  urlOf: (key: string, b: Blob) => string;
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
  /** Cards being named again (a moved outline). */
  renaming: ReadonlySet<number>;
}

/** One row per card of a photo: its cut-out, the card it's taken for, how its print and language were found, its finish. */
export function ScanTable({ photo, urlOf, selected, onSelect, onHover, onEdit, onDelete, onPickPrint, checking, renaming }: ScanTableProps) {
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
        {photo.cards.map((c) => (
          <ScanRow
            key={c.n}
            c={c}
            src={urlOf(cutKey(photo.id, c), c.crop)}
            selected={selected === c.n}
            onSelect={() => onSelect(selected === c.n ? null : c.n)}
            onHover={onHover && (() => onHover(c.n))}
            onEdit={onEdit && ((change) => onEdit(c.n, change))}
            onDelete={onDelete && (() => onDelete(c.n))}
            onPickPrint={onPickPrint && (() => onPickPrint(c.n))}
            checking={checking}
            renaming={renaming.has(c.n)}
          />
        ))}
      </Table.Tbody>
    </Table>
  );
}

function ScanRow({ c, src, selected, onSelect, onHover, onEdit, onDelete, onPickPrint, checking, renaming }: {
  c: StoredCard;
  src: string;
  selected: boolean;
  onSelect: () => void;
  onHover?: () => void;
  onEdit?: (change: CardChange) => void;
  onDelete?: () => void;
  onPickPrint?: () => void;
  checking: Checking;
  renaming: boolean;
}) {
  // Its print in its language when Scryfall has it.
  const print = shownPrint(c);
  const status = cardStatus(c, { checking: checking !== 'off' });
  const face = print?.back ? 'back' : 'front';
  return (
    <Table.Tr onClick={onSelect} onMouseEnter={onHover} bg={selected ? 'var(--mantine-color-blue-light)' : undefined} style={{ cursor: 'pointer' }}>
      <Table.Td>
        <Tooltip label={statusWhy(c, status)}>
          <div>
            <CardNumber n={c.n} color={STATUS_COLOR[status]} busy={status === 'pending' || renaming} />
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
        <PrintHow c={c} checking={checking} onPickPrint={onPickPrint} />
      </Table.Td>
      <Table.Td onClick={(e) => e.stopPropagation()}>
        <Stack gap={2}>
          <LanguageSelect c={c} onEdit={onEdit} />
          <LangPrintNote c={c} />
        </Stack>
      </Table.Td>
      <Table.Td onClick={(e) => e.stopPropagation()}>
        <FinishSelect c={c} onEdit={onEdit} />
      </Table.Td>
      {onDelete && (
        <Table.Td onClick={(e) => e.stopPropagation()}>
          <DeleteCard onDelete={onDelete} />
        </Table.Td>
      )}
    </Table.Tr>
  );
}
