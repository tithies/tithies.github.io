import { Group, HoverCard, Image, Paper, Stack, Text, Tooltip } from '@mantine/core';
import { IconPhoto } from '@tabler/icons-react';
import type { CSSProperties } from 'react';
import { scryfallImage } from '@/lib/f2f/links';
import { FoilSheen } from '@/lib/ui/Foil';
import { cardFinish, cardStatus, shownPrint } from '../scan-export';
import type { StoredCard } from '../scan-session';
import { CardName, CardNumber, DeleteCard, FinishSelect, LangPrintNote, LanguageSelect, PrintHow, STATUS_COLOR, statusWhy, upright, type CardChange, type Checking } from './ScanCardParts';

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
 * A card's small editor, floating beside it on the photo (LabelEditor's `panel`), bordered in the card's colour (its
 * outline's): the print it's taken for, large (the card as it is in the photo, upright, on hover of "In the photo"),
 * then what its row in the table says and changes.
 */
export function ScanCardPanel({ c, src, checking, renaming, onEdit, onDelete, onPickPrint }: ScanCardPanelProps) {
  // Its print in its language when Scryfall has it.
  const print = shownPrint(c);
  const status = cardStatus(c, { checking: checking !== 'off' });
  const pic = print ? scryfallImage(print.scryfallId, 'normal', print.back ? 'back' : 'front') : null;
  return (
    <Paper shadow="lg" radius="md" p="xs" w={PIC_W + 2 * 10 + 2 * BORDER} style={FLOATING(STATUS_COLOR[status])}>
      <Stack gap={8}>
        <Group gap="xs" wrap="nowrap" align="flex-start">
          <Tooltip label={statusWhy(c, status)} withinPortal>
            <div>
              <CardNumber n={c.n} color={STATUS_COLOR[status]} busy={status === 'pending' || renaming} />
            </div>
          </Tooltip>
          <CardName c={c} />
        </Group>
        {pic ? (
          <FoilSheen finish={cardFinish(c)} radius={10} badge="lg">
            <Image src={pic} w={PIC_W} radius={10} alt={print?.name ?? ''} />
          </FoilSheen>
        ) : (
          <Image src={src} w={PIC_W} radius={6} alt={`Card ${c.n} in the photo`} style={upright(c)} />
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
                  <Image src={src} w={CUT_W} radius="md" alt={`Card ${c.n} in the photo`} style={upright(c)} />
                </HoverCard.Dropdown>
              </HoverCard>
            ) : (
              <span />
            )}
            {onDelete && <DeleteCard onDelete={onDelete} label />}
          </Group>
        )}
        <PrintHow c={c} checking={checking} onPickPrint={onPickPrint} />
        <Group gap={8} wrap="nowrap" align="flex-end">
          <LanguageSelect c={c} onEdit={onEdit} w={(PIC_W - 8) / 2} />
          <FinishSelect c={c} onEdit={onEdit} w={(PIC_W - 8) / 2} />
        </Group>
        <LangPrintNote c={c} />
      </Stack>
    </Paper>
  );
}
