import { Badge, Box, Button, Group, HoverCard, Image, Modal, SimpleGrid, Stack, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { IconPhoto } from '@tabler/icons-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { LANGUAGE_LABELS } from '@/lib/cards/languages';
import type { Finish } from '@/lib/cards/types';
import { scryfallImage } from '@/lib/f2f/links';
import { finishLabel, isShiny } from '@/lib/format';
import { FinishText, FoilSheen } from '@/lib/ui/Foil';
import { ScryfallIcon } from '@/lib/ui/ScryfallLink';
import type { IndexPrint } from '../index-file';
import type { CardMatch } from '../pipeline';
import type { PrintInfo } from '../reference';
import { cardFinish, chosenPrint, finishesOf, nameDoubt, pickerPrints, printKey as keyOf } from '../scan-export';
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

/** A print shown large, in a finish (none: the finish the card would get with it, `finishWith`). */
interface Shown {
  p: PrintInfo;
  finish?: Finish;
}

/** The finishes a print exists in, when the index says (an older scan's rows may not). */
const finishesKnown = (p: PrintInfo): Finish[] => ((p as Partial<IndexPrint>).finishes ? finishesOf(p as CardMatch) : []);

/** The finish the card gets when this print is picked without one: its ★ or • read, else the print's usual finish. */
const finishWith = (card: StoredCard, p: PrintInfo): Finish => cardFinish({ ...card, edit: { ...card.edit, print: { ...p, score: 0 }, finish: undefined } });

/**
 * A print to pick: its picture (shining when the print exists only in foil or etched), and its set and number (or
 * `caption`, e.g. another card's name), with a link to its Scryfall page at the caption's right (outside the button:
 * opening it doesn't pick the print); under it, when it comes in foil or etched, each of its finishes as a button
 * (non-foil too: the picture picks it in the finish read on the card, so a ★ read on it made the picture foil and
 * left no way to pick it non-foil, 2026-12-03), to pick it in that finish.
 * Pointing at it or at a finish (or reaching them with the keyboard) shows it large on the left (`onHover`), leaving
 * it shows the chosen one (`onLeave`). `currentFinish`: the card's finish when this is its print.
 */
function Thumb({ p, current, currentFinish, onPick, onHover, onLeave, caption }: { p: CardMatch; current: boolean; currentFinish: Finish | null; onPick: (finish?: Finish) => void; onHover: (finish?: Finish) => void; onLeave: () => void; caption?: string }) {
  const finishes = finishesKnown(p);
  const buttons = finishes.some(isShiny) ? finishes : [];
  // Only foil (or etched): that's how it comes, so its picture shines.
  const only = finishes.length && !finishes.includes('nonFoil') ? finishes[0] : null;
  return (
    <Box w={THUMB_W} mx="auto" onMouseEnter={() => onHover()} onMouseLeave={onLeave}>
      <Box pos="relative">
        <Tooltip label={`${caption ? `${p.name} · ` : ''}${p.setName} · #${p.cn}${p.lang && p.lang !== 'en' ? ` · ${p.lang.toUpperCase()}` : ''}`} withinPortal>
          <UnstyledButton onClick={() => onPick()} onFocus={() => onHover()} onBlur={onLeave} w={THUMB_W} style={{ borderRadius: 6, outline: current ? '3px solid var(--mantine-color-blue-5)' : undefined }}>
            <Stack gap={2} align="center">
              <FoilSheen finish={only} radius={5}>
                <Image src={scryfallImage(p.scryfallId, 'small', p.back ? 'back' : 'front')} w={THUMB_W} radius={5} alt={p.name} loading="lazy" />
              </FoilSheen>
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
      {buttons.length > 0 && (
        // Narrow, so "Non-foil" and "✦ Foil" fit side by side under the picture.
        <Group gap={3} justify="center" mt={4}>
          {buttons.map((f) => (
            <Button
              key={f}
              size="compact-xs"
              radius="xl"
              px={5}
              variant={current && currentFinish === f ? 'light' : 'default'}
              aria-label={`Pick ${p.set.toUpperCase()} #${p.cn} ${finishLabel(f).toLowerCase()}`}
              onMouseEnter={() => onHover(f)}
              onMouseLeave={() => onHover()}
              onFocus={() => onHover(f)}
              onBlur={onLeave}
              onClick={() => onPick(f)}
            >
              <FinishText finish={f} />
            </Button>
          ))}
        </Group>
      )}
    </Box>
  );
}

/**
 * The print shown large on the left: the one pointed at, else the one the card is taken for, in `finish` (with its
 * shine); its set, number, language and finish, and the card as photographed on hover of "In the photo" (`cutout`), to
 * compare.
 */
function Preview({ p, finish, current, card, cutout }: { p: PrintInfo | undefined; finish: Finish | null; current: boolean; card: StoredCard; cutout?: string }) {
  if (!p) return null;
  const lang = p.lang && p.lang !== 'en' ? ` · ${LANGUAGE_LABELS[p.lang] ?? p.lang.toUpperCase()}` : '';
  return (
    <Stack gap={6}>
      <FoilSheen finish={finish} radius={12} badge="lg">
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
          {finish && (
            <>
              {' · '}
              <FinishText finish={finish} />
            </>
          )}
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
export function ScanPrintPicker({ card, cutout, prints, onPick, onClose }: { card: StoredCard; cutout?: string; prints: readonly IndexPrint[]; onPick: (p: CardMatch, finish?: Finish) => void; onClose: () => void }) {
  const current = chosenPrint(card);
  const currentFinish = cardFinish(card);
  const [all, setAll] = useState(false);
  /** The print (and finish) pointed at, in the grids or the search's list; null: the chosen one. */
  const [hovered, setHovered] = useState<Shown | null>(null);
  const leaving = useRef<number | undefined>(undefined);
  const enter = (s: Shown) => {
    window.clearTimeout(leaving.current);
    setHovered(s);
  };
  const leave = () => {
    window.clearTimeout(leaving.current);
    leaving.current = window.setTimeout(() => setHovered(null), LEAVE_MS);
  };
  useEffect(() => () => window.clearTimeout(leaving.current), []);
  const { sameArt, others } = useMemo(() => pickerPrints(card, prints), [card, prints]);
  const doubt = useMemo(() => nameDoubt(card), [card]);
  const isCurrent = (p: PrintInfo) => !!current && keyOf(p) === keyOf(current);
  /** Picked without a finish (its picture): the finish read on the card, else the print's usual one. */
  const pick = (p: CardMatch, finish?: Finish) => {
    onPick(p, finish);
    onClose();
  };
  const shown = all ? others : others.slice(0, FIRST);
  const view: Shown | null = hovered ?? (current ? { p: current, finish: currentFinish } : null);
  const viewFinish = view ? (view.finish ?? finishWith(card, view.p)) : null;
  const viewCurrent = !!view && isCurrent(view.p) && viewFinish === currentFinish;
  const thumb = (p: CardMatch, caption?: string) => (
    <Thumb
      key={keyOf(p)}
      p={p}
      current={!caption && isCurrent(p)}
      currentFinish={currentFinish}
      caption={caption}
      onPick={(f) => pick(p, f)}
      onHover={(f) => enter({ p, finish: f })}
      onLeave={leave}
    />
  );

  return (
    <Modal opened onClose={onClose} title={doubt ? `Which card is it? Most like ${current?.name ?? '?'}` : `The print of ${current?.name ?? 'this card'}`} size="min(1240px, calc(100vw - 32px))">
      <Group align="flex-start" wrap="nowrap" gap="lg">
        <Box visibleFrom="sm" w={PREVIEW_W} style={{ position: 'sticky', top: PREVIEW_TOP, flexShrink: 0 }}>
          <Preview p={view?.p} finish={viewFinish} current={viewCurrent} card={card} cutout={cutout} />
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
                {sameArt.map((p) => thumb(p))}
              </SimpleGrid>
            </Stack>
          )}
          {others.length > 0 && (
            <Stack gap="xs">
              <Text fw={600} size="sm">
                {sameArt.length ? 'Other prints of this card' : 'Prints of this card'} ({others.length})
              </Text>
              <SimpleGrid cols={{ base: 3, sm: 5, md: 6 }}>
                {shown.map((p) => thumb(p))}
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
                {doubt.others.map((p) => thumb(p, p.name))}
              </SimpleGrid>
            </Stack>
          )}
          <Stack gap="xs">
            <Text fw={600} size="sm">
              Another card
            </Text>
            <PrintPicker prints={prints} placeholder="Name, set or number: sol ring mkc" nothingFound="No such card" w={360} onPick={(p) => pick({ ...p, score: 0 })} onHover={(p) => (p ? enter({ p }) : leave())} />
          </Stack>
        </Stack>
      </Group>
    </Modal>
  );
}
