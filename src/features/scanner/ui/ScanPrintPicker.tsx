import { Badge, Box, Button, Group, HoverCard, Image, Modal, SimpleGrid, Stack, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { IconPhoto } from '@tabler/icons-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { LANGUAGE_LABELS } from '@/lib/cards/languages';
import { scryfallImage } from '@/lib/f2f/links';
import { FoilSheen } from '@/lib/ui/Foil';
import { ScryfallIcon } from '@/lib/ui/ScryfallLink';
import type { IndexPrint } from '../index-file';
import type { CardMatch } from '../pipeline';
import type { PrintInfo } from '../reference';
import { cardFinish, chosenPrint, nameDoubt, pickerPrints, printKey as keyOf } from '../scan-export';
import type { StoredCard } from '../scan-session';
import { PrintPicker } from './PrintPicker';
import { upright } from './ScanCardParts';

/** Other prints shown before "Show all". */
const FIRST = 24;

/** The thumbnail's width. */
const THUMB_W = 110;
/** The large picture's width on the left (wide screens only). */
const PREVIEW_W = 300;
/** Under the dialog's title bar, which stays at its top while the prints scroll. */
const PREVIEW_TOP = 64;
/** Leaving a print shows the chosen one again after this (ms): moving straight to the next print doesn't flash it. */
const LEAVE_MS = 120;

/**
 * A print to pick: its picture, and its set and number (or `caption`, e.g. another card's name), with a link to its
 * Scryfall page at the caption's right (outside the button: opening it doesn't pick the print). Pointing at it (or
 * reaching it with the keyboard) shows it large on the left (`onHover`), leaving it shows the chosen one (`onLeave`).
 */
function Thumb({ p, current, onPick, onHover, onLeave, caption }: { p: CardMatch; current: boolean; onPick: () => void; onHover: () => void; onLeave: () => void; caption?: string }) {
  return (
    <Box pos="relative" w={THUMB_W} mx="auto" onMouseEnter={onHover} onMouseLeave={onLeave}>
      <Tooltip label={`${caption ? `${p.name} · ` : ''}${p.setName} · #${p.cn}${p.lang && p.lang !== 'en' ? ` · ${p.lang.toUpperCase()}` : ''}`} withinPortal>
        <UnstyledButton onClick={onPick} onFocus={onHover} onBlur={onLeave} w={THUMB_W} style={{ borderRadius: 6, outline: current ? '3px solid var(--mantine-color-blue-5)' : undefined }}>
          <Stack gap={2} align="center">
            <Image src={scryfallImage(p.scryfallId, 'small', p.back ? 'back' : 'front')} w={THUMB_W} radius={5} alt={p.name} loading="lazy" />
            <Text size="xs" fw={current ? 700 : 400} ta="center" lineClamp={2} px={18}>
              {caption ?? `${p.set.toUpperCase()} #${p.cn}`}
            </Text>
          </Stack>
        </UnstyledButton>
      </Tooltip>
      <Box pos="absolute" right={0} bottom={-2}>
        <ScryfallIcon print={p} size="xs" />
      </Box>
    </Box>
  );
}

/**
 * The print shown large on the left: the one pointed at, else the one the card is taken for (with its finish's shine),
 * its set, number and language, and the card as photographed on hover of "In the photo" (`cutout`), to compare.
 */
function Preview({ p, current, card, cutout }: { p: PrintInfo | undefined; current: boolean; card: StoredCard; cutout?: string }) {
  if (!p) return null;
  const lang = p.lang && p.lang !== 'en' ? ` · ${LANGUAGE_LABELS[p.lang] ?? p.lang.toUpperCase()}` : '';
  return (
    <Stack gap={6}>
      <FoilSheen finish={current ? cardFinish(card) : null} radius={12} badge="lg">
        <Image src={scryfallImage(p.scryfallId, 'normal', p.back ? 'back' : 'front')} w={PREVIEW_W} radius={12} alt={p.name} />
      </FoilSheen>
      <Stack gap={0}>
        <Group gap={6} wrap="nowrap" justify="space-between">
          <Text size="sm" fw={600} lineClamp={1}>
            {p.name}
          </Text>
          <ScryfallIcon print={p} size="xs" />
        </Group>
        <Text size="xs" c="dimmed">
          {p.setName} · {p.set.toUpperCase()} #{p.cn}
          {lang}
        </Text>
        <Text size="xs" c={current ? 'blue' : 'dimmed'}>
          {current ? 'The one it’s taken for' : 'Click it to pick it'}
        </Text>
      </Stack>
      {cutout && (
        <HoverCard openDelay={100} position="right" shadow="md" withinPortal>
          <HoverCard.Target>
            <Group gap={4} wrap="nowrap" style={{ cursor: 'default', alignSelf: 'flex-start' }}>
              <IconPhoto size={14} color="var(--mantine-color-dimmed)" />
              <Text size="xs" c="dimmed" td="underline" style={{ textDecorationStyle: 'dotted' }}>
                In the photo
              </Text>
            </Group>
          </HoverCard.Target>
          <HoverCard.Dropdown p={4}>
            <Image src={cutout} w={PREVIEW_W} radius="md" alt={`Card ${card.n} in the photo`} style={upright(card)} />
          </HoverCard.Dropdown>
        </HoverCard>
      )}
    </Stack>
  );
}

/**
 * The print of one scanned card: the prints with its artwork first (those the check decides between), then every
 * other print of that card (the chosen one first), then, when the card itself is in doubt, the other cards it may be,
 * then any other card of the index by name. On a wide screen, the print pointed at (else the chosen one) shows large
 * on the left (the user's wish, 2026-12-03), and stays in view while the prints scroll.
 */
export function ScanPrintPicker({ card, cutout, prints, onPick, onClose }: { card: StoredCard; cutout?: string; prints: readonly IndexPrint[]; onPick: (p: CardMatch) => void; onClose: () => void }) {
  const current = chosenPrint(card);
  const [all, setAll] = useState(false);
  /** The print pointed at (in the grids or the search's list); null: the chosen one. */
  const [hovered, setHovered] = useState<PrintInfo | null>(null);
  const leaving = useRef<number | undefined>(undefined);
  const enter = (p: PrintInfo) => {
    window.clearTimeout(leaving.current);
    setHovered(p);
  };
  const leave = () => {
    window.clearTimeout(leaving.current);
    leaving.current = window.setTimeout(() => setHovered(null), LEAVE_MS);
  };
  useEffect(() => () => window.clearTimeout(leaving.current), []);
  const { sameArt, others } = useMemo(() => pickerPrints(card, prints), [card, prints]);
  const doubt = useMemo(() => nameDoubt(card), [card]);
  const isCurrent = (p: CardMatch) => !!current && keyOf(p) === keyOf(current);
  const pick = (p: CardMatch) => {
    onPick(p);
    onClose();
  };
  const shown = all ? others : others.slice(0, FIRST);
  const previewed = hovered ?? current;

  return (
    <Modal opened onClose={onClose} title={doubt ? `Which card is it? Most like ${current?.name ?? '?'}` : `The print of ${current?.name ?? 'this card'}`} size="min(1240px, calc(100vw - 32px))">
      <Group align="flex-start" wrap="nowrap" gap="lg">
        <Box visibleFrom="sm" w={PREVIEW_W} style={{ position: 'sticky', top: PREVIEW_TOP, flexShrink: 0 }}>
          <Preview p={previewed} current={!hovered || (!!current && keyOf(hovered) === keyOf(current))} card={card} cutout={cutout} />
        </Box>
        <Stack style={{ flex: 1, minWidth: 0 }}>
          {sameArt.length > 0 && (
            <Stack gap="xs">
              <Group gap="xs">
                <Text fw={600} size="sm">
                  Same artwork
                </Text>
                <Badge size="xs" variant="light">
                  {sameArt.length} prints
                </Badge>
              </Group>
              <Text size="xs" c="dimmed">
                They differ only by the set symbol, the collector line at the bottom left, and stamps (promo, The List).
              </Text>
              <SimpleGrid cols={{ base: 3, sm: 5, md: 6 }}>
                {sameArt.map((p) => (
                  <Thumb key={keyOf(p)} p={p} current={isCurrent(p)} onPick={() => pick(p)} onHover={() => enter(p)} onLeave={leave} />
                ))}
              </SimpleGrid>
            </Stack>
          )}
          {others.length > 0 && (
            <Stack gap="xs">
              <Text fw={600} size="sm">
                {sameArt.length ? 'Other prints of this card' : 'Prints of this card'} ({others.length})
              </Text>
              <SimpleGrid cols={{ base: 3, sm: 5, md: 6 }}>
                {shown.map((p) => (
                  <Thumb key={keyOf(p)} p={p} current={isCurrent(p)} onPick={() => pick(p)} onHover={() => enter(p)} onLeave={leave} />
                ))}
              </SimpleGrid>
              {!all && others.length > FIRST && (
                <Button size="xs" variant="subtle" onClick={() => setAll(true)} style={{ alignSelf: 'flex-start' }}>
                  Show all {others.length}
                </Button>
              )}
            </Stack>
          )}
          {!!doubt?.others.length && (
            <Stack gap="xs">
              <Text fw={600} size="sm">
                Other cards it may be
              </Text>
              <Text size="xs" c="dimmed">
                The photo matches {current?.name ?? 'this card'} {doubt.level === 'unknown' ? 'poorly' : 'only a little better than these'}.
              </Text>
              <SimpleGrid cols={{ base: 3, sm: 5, md: 6 }}>
                {doubt.others.map((p) => (
                  <Thumb key={keyOf(p)} p={p} current={false} caption={p.name} onPick={() => pick(p)} onHover={() => enter(p)} onLeave={leave} />
                ))}
              </SimpleGrid>
            </Stack>
          )}
          <Stack gap="xs">
            <Text fw={600} size="sm">
              Another card
            </Text>
            <PrintPicker prints={prints} placeholder="Name, set or number: sol ring mkc" nothingFound="No such card" w={360} onPick={(p) => pick({ ...p, score: 0 })} onHover={(p) => (p ? enter(p) : leave())} />
          </Stack>
        </Stack>
      </Group>
    </Modal>
  );
}
