import { Badge, Box, Button, Group, Image, Modal, SimpleGrid, Stack, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { useMemo, useState } from 'react';
import { scryfallImage } from '@/lib/f2f/links';
import { ScryfallIcon } from '@/lib/ui/ScryfallLink';
import type { IndexPrint } from '../index-file';
import type { CardMatch } from '../pipeline';
import { chosenPrint, nameDoubt, pickerPrints, printKey as keyOf } from '../scan-export';
import type { StoredCard } from '../scan-session';
import { PrintPicker } from './PrintPicker';

/** Other prints shown before "Show all". */
const FIRST = 24;

/** The thumbnail's width. */
const THUMB_W = 110;

/**
 * A print to pick: its picture, and its set and number (or `caption`, e.g. another card's name), with a link to its
 * Scryfall page at the caption's right (outside the button: opening it doesn't pick the print).
 */
function Thumb({ p, current, onPick, caption }: { p: CardMatch; current: boolean; onPick: () => void; caption?: string }) {
  return (
    <Box pos="relative" w={THUMB_W} mx="auto">
      <Tooltip label={`${caption ? `${p.name} · ` : ''}${p.setName} · #${p.cn}${p.lang && p.lang !== 'en' ? ` · ${p.lang.toUpperCase()}` : ''}`} withinPortal>
        <UnstyledButton onClick={onPick} w={THUMB_W} style={{ borderRadius: 6, outline: current ? '3px solid var(--mantine-color-blue-5)' : undefined }}>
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
 * The print of one scanned card: the prints with its artwork first (those the check decides between), then every
 * other print of that card (the chosen one first), then, when the card itself is in doubt, the other cards it may be,
 * then any other card of the index by name.
 */
export function ScanPrintPicker({ card, prints, onPick, onClose }: { card: StoredCard; prints: readonly IndexPrint[]; onPick: (p: CardMatch) => void; onClose: () => void }) {
  const current = chosenPrint(card);
  const [all, setAll] = useState(false);
  const { sameArt, others } = useMemo(() => pickerPrints(card, prints), [card, prints]);
  const doubt = useMemo(() => nameDoubt(card), [card]);
  const isCurrent = (p: CardMatch) => !!current && keyOf(p) === keyOf(current);
  const pick = (p: CardMatch) => {
    onPick(p);
    onClose();
  };
  const shown = all ? others : others.slice(0, FIRST);

  return (
    <Modal opened onClose={onClose} title={doubt ? `Which card is it? Most like ${current?.name ?? '?'}` : `The print of ${current?.name ?? 'this card'}`} size="xl">
      <Stack>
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
                <Thumb key={keyOf(p)} p={p} current={isCurrent(p)} onPick={() => pick(p)} />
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
                <Thumb key={keyOf(p)} p={p} current={isCurrent(p)} onPick={() => pick(p)} />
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
                <Thumb key={keyOf(p)} p={p} current={false} caption={p.name} onPick={() => pick(p)} />
              ))}
            </SimpleGrid>
          </Stack>
        )}
        <Stack gap="xs">
          <Text fw={600} size="sm">
            Another card
          </Text>
          <PrintPicker prints={prints} placeholder="Name, set or number: sol ring mkc" nothingFound="No such card" w={360} onPick={(p) => pick({ ...p, score: 0 })} />
        </Stack>
      </Stack>
    </Modal>
  );
}
