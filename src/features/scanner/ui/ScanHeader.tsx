import { Group, List, Stack, Text, Title, Tooltip, UnstyledButton } from '@mantine/core';
import { IconAlertTriangle } from '@tabler/icons-react';
import type { ReactNode } from 'react';

const SMALL = 'Cards small in the photo (under about 400 pixels tall) or mostly covered by others may get the wrong print or name, or be missed: take a closer photo.';
/** What the Scanner doesn't handle well yet (README "Limits"), shown on hover of "Known limitations". */
const LIMITS = [
  'Promo-stamped prints (prerelease, promo packs) and The List’s prints are often taken for the regular print: look for the stamp in the art or the List’s icon at the bottom left, and pick the print.',
  'Foil isn’t detected: set the finish on each row.',
  SMALL,
];
/** The same once the Scanner reads stamps, The List's icon and the foil marks (the marks model installed). */
const LIMITS_MARKS = [
  'Other promo stamps (store, event), and foil treatments of one card (halo, surge, galaxy) aren’t told apart: pick the print.',
  'Foil is read from the ★ or • on the bottom line of cards since 2014, and from the shooting star (or its absence) on old-frame cards from Seventh Edition (2001) on; on the others, set the finish on each row. When it can’t be read, the card asks you to check it.',
  SMALL,
];

function KnownLimits({ marks }: { marks: boolean }) {
  return (
    <Tooltip
      multiline
      w={380}
      withinPortal
      events={{ hover: true, focus: true, touch: true }}
      label={
        <Stack gap={4}>
          <Text size="sm" fw={600}>
            Not handled well yet
          </Text>
          <List size="sm" spacing={4}>
            {(marks ? LIMITS_MARKS : LIMITS).map((l) => (
              <List.Item key={l}>{l}</List.Item>
            ))}
          </List>
        </Stack>
      }
    >
      <UnstyledButton aria-label="Known limitations of the Scanner">
        <Group gap={4} wrap="nowrap">
          <IconAlertTriangle size={16} color="var(--mantine-color-red-6)" />
          <Text size="sm" fw={600} c="red.6">
            Known limitations
          </Text>
        </Group>
      </UnstyledButton>
    </Tooltip>
  );
}

/** The Scanner page's title, its known limitations (`marks`: the marks model installed), what it does, and on the right
 * `aside` (the ready line). */
export function ScanHeader({ aside, marks = false }: { aside?: ReactNode; marks?: boolean }) {
  return (
    <Group justify="space-between" align="flex-end">
      <Stack gap={2}>
        <Group gap="md" align="center">
          <Title order={2}>Scanner</Title>
          <KnownLimits marks={marks} />
        </Group>
        <Text size="sm" c="dimmed">
          Photos of your cards: each card is found and named, its print and language read, then you add them to your collection or a binder.
        </Text>
      </Stack>
      {aside}
    </Group>
  );
}
