import { Group, Image, Paper, Stack, Text, Tooltip } from '@mantine/core';
import { scryfallImage } from '@/lib/f2f/links';
import { cardStatus, chosenPrint } from '../scan-export';
import type { StoredCard } from '../scan-session';
import { CardName, CardNumber, Cutout, DeleteCard, FinishSelect, LanguageSelect, PrintHow, STATUS_COLOR, statusWhy, type CardChange, type Checking } from './ScanCardParts';

/** Each picture's width in the panel. */
const PIC_W = 146;

export interface ScanCardPanelProps {
  c: StoredCard;
  /** The card's cut-out (its address). */
  src: string;
  checking: Checking;
  /** Being named again (a moved outline). */
  renaming: boolean;
  /** Without these the panel is read-only (the tab watching another tab's scan). */
  onEdit?: (change: CardChange) => void;
  onDelete?: () => void;
  onPickPrint?: () => void;
}

/**
 * A card's small editor, floating beside it on the photo (LabelEditor's `panel`): the card as it is in the photo, large
 * and upright, beside the print it's taken for, then what its row in the table says and changes.
 */
export function ScanCardPanel({ c, src, checking, renaming, onEdit, onDelete, onPickPrint }: ScanCardPanelProps) {
  const print = chosenPrint(c);
  const status = cardStatus(c, { checking: checking !== 'off' });
  const pic = print ? scryfallImage(print.scryfallId, 'normal', print.back ? 'back' : 'front') : null;
  return (
    <Paper withBorder shadow="lg" radius="md" p="xs" w={2 * PIC_W + 8 + 2 * 10}>
      <Stack gap={8}>
        <Group gap="xs" wrap="nowrap" align="flex-start">
          <Tooltip label={statusWhy(c, status)} withinPortal>
            <div>
              <CardNumber n={c.n} color={STATUS_COLOR[status]} busy={status === 'pending' || renaming} />
            </div>
          </Tooltip>
          <CardName c={c} />
        </Group>
        <Group gap={8} wrap="nowrap" align="flex-start">
          <Stack gap={2} align="center">
            <Cutout c={c} src={src} w={PIC_W} />
            <Text size="xs" c="dimmed">
              In the photo
            </Text>
          </Stack>
          <Stack gap={2} align="center">
            {pic ? <Image src={pic} w={PIC_W} radius={6} alt={print?.name ?? ''} /> : <div style={{ width: PIC_W }} />}
            <Text size="xs" c="dimmed">
              Taken for
            </Text>
          </Stack>
        </Group>
        <PrintHow c={c} checking={checking} onPickPrint={onPickPrint} />
        <Group gap={8} wrap="nowrap">
          <LanguageSelect c={c} onEdit={onEdit} w={PIC_W} />
          <FinishSelect c={c} onEdit={onEdit} w={PIC_W} />
        </Group>
        {onDelete && (
          <Group justify="flex-end">
            <DeleteCard onDelete={onDelete} label />
          </Group>
        )}
      </Stack>
    </Paper>
  );
}
