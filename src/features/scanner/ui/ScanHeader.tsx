import { Group, List, Stack, Text, Title, Tooltip, UnstyledButton } from '@mantine/core';
import { IconAlertTriangle } from '@tabler/icons-react';
import type { ReactNode } from 'react';

/** What the Scanner doesn't handle well yet (README "Limits"), shown on hover of "Known limitations". */
const LIMITS = [
  'Promo-stamped prints (prerelease, promo packs) and The List’s prints are often taken for the regular print: look for the stamp in the art or the List’s icon at the bottom left, and pick the print.',
  'Foil isn’t detected: set the finish on each row.',
  'Cards small in the photo (under about 400 pixels tall) or mostly covered by others may get the wrong print or name, or be missed: take a closer photo.',
];

function KnownLimits() {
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
            {LIMITS.map((l) => (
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

/** The Scanner page's title, its known limitations, what it does, and on the right `aside` (the ready line). */
export function ScanHeader({ aside }: { aside?: ReactNode }) {
  return (
    <Group justify="space-between" align="flex-end">
      <Stack gap={2}>
        <Group gap="md" align="center">
          <Title order={2}>Scanner</Title>
          <KnownLimits />
        </Group>
        <Text size="sm" c="dimmed">
          Photos of your cards: each card is found and named, its print and language read, then you add them to your collection or a binder.
        </Text>
      </Stack>
      {aside}
    </Group>
  );
}
