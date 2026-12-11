import { Group, HoverCard, Image, Paper, Stack, Text, Tooltip } from '@mantine/core';
import { IconPhoto } from '@tabler/icons-react';
import { memo, type CSSProperties } from 'react';
import { scryfallImage } from '@/lib/f2f/links';
import { FoilSheen } from '@/lib/ui/Foil';
import { cardFinish, shownPrint, type CardStatus } from '../scan-export';
import type { StoredCard } from '../scan-session';
import { usePicture } from './pictures';
import { CardName, CardNumber, confirmPick, cutKey, Cutout, DeleteCard, FinishSelect, LangPrintNote, LanguageSelect, PrintHow, STATUS_COLOR, statusWhy, type CardChange, type Checking } from './ScanCardParts';

/** The picture's width in the panel (the panel's inner width), and the card in the photo's when shown. */
const PIC_W = 280;
const CUT_W = 300;
/** Its border, in the card's colour (as its outline on the photo). */
const BORDER = 2;
/**
 * It floats over the photo, like the dashboard's dialogs and dropdowns: as see-through as those (the dashboard's glass,
 * dashboard.css) and blurring what's under it; bordered in `color`; never taller than the window (it scrolls then).
 */
const FLOATING = (color: string): CSSProperties =>
  ({
    border: `${BORDER}px solid var(--mantine-color-${color}-6)`,
    maxHeight: 'calc(100dvh - 16px)',
    overflowY: 'auto',
    '--ti-glass': 'var(--ti-glass-float)',
    backdropFilter: 'blur(var(--ti-glass-blur))',
    WebkitBackdropFilter: 'blur(var(--ti-glass-blur))',
  }) as CSSProperties;

export interface ScanCardPanelProps {
  c: StoredCard;
  /** Its photo (its cut-out's key). */
  photoId: string;
  status: CardStatus;
  /** Being checked or named again: a ring around its number. */
  busy: boolean;
  checking: Checking;
  /** Without these the panel is read-only (the tab watching another tab's scan). They take the card's number. */
  onEdit?: (n: number, change: CardChange) => void;
  onDelete?: (n: number) => void;
  onPickPrint?: (n: number) => void;
}

/**
 * A card's small editor, floating beside it on the photo (LabelEditor's `panel`), bordered in the card's colour (its
 * outline's): the print it's taken for, large (the card as it is in the photo, upright, on hover of "In the photo"),
 * then what its row in the table says and changes, with "That's right" on a card to review (it keeps the card and print
 * shown). It draws again only when its card or status changes (not as the pointer moves over the photo).
 */
export const ScanCardPanel = memo(function ScanCardPanel({ c, photoId, status, busy, checking, onEdit, onDelete, onPickPrint }: ScanCardPanelProps) {
  // Its print in its language when Scryfall has it.
  const print = shownPrint(c);
  const src = usePicture(cutKey(photoId, c));
  const pic = print ? scryfallImage(print.scryfallId, 'normal', print.back ? 'back' : 'front') : null;
  const edit = onEdit && ((change: CardChange) => onEdit(c.n, change));
  return (
    <Paper shadow="lg" radius="md" p="xs" w={PIC_W + 2 * 10 + 2 * BORDER} style={FLOATING(STATUS_COLOR[status])}>
      <Stack gap={8}>
        <Group gap="xs" wrap="nowrap" align="flex-start">
          <Tooltip label={statusWhy(c, status)} withinPortal>
            <div>
              <CardNumber n={c.n} color={STATUS_COLOR[status]} busy={busy} />
            </div>
          </Tooltip>
          <CardName c={c} />
        </Group>
        {pic ? (
          <FoilSheen finish={cardFinish(c)} radius={10} badge="lg">
            <Image src={pic} w={PIC_W} radius={10} alt={print?.name ?? ''} />
          </FoilSheen>
        ) : (
          <Cutout c={c} src={src} w={PIC_W} radius={6} />
        )}
        {/* Under the picture: the card as photographed on hover, and Delete on the right. */}
        {(pic || onDelete) && (
          <Group justify="space-between" wrap="nowrap">
            {pic ? (
              <HoverCard openDelay={100} position="right" shadow="md" withinPortal>
                <HoverCard.Target>
                  <Group gap={4} wrap="nowrap" style={{ cursor: 'default' }}>
                    <IconPhoto size={14} color="var(--mantine-color-dimmed)" />
                    <Text size="xs" c="dimmed" td="underline" style={{ textDecorationStyle: 'dotted' }}>
                      In the photo
                    </Text>
                  </Group>
                </HoverCard.Target>
                <HoverCard.Dropdown p={4}>
                  <Cutout c={c} src={src} w={CUT_W} radius={8} />
                </HoverCard.Dropdown>
              </HoverCard>
            ) : (
              <span />
            )}
            {onDelete && <DeleteCard onDelete={() => onDelete(c.n)} label />}
          </Group>
        )}
        {/* "That's right": the card and print shown are kept as they are, without opening the picker. */}
        <PrintHow c={c} checking={checking} onPickPrint={onPickPrint && (() => onPickPrint(c.n))} onConfirm={edit && (() => edit(confirmPick))} />
        <Group gap={8} wrap="nowrap" align="flex-end">
          <LanguageSelect c={c} onEdit={edit} w={(PIC_W - 8) / 2} />
          <FinishSelect c={c} onEdit={edit} w={(PIC_W - 8) / 2} />
        </Group>
        <LangPrintNote c={c} />
      </Stack>
    </Paper>
  );
});
