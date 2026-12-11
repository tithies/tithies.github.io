import { ActionIcon, Badge, Box, Card, Group, Image, Loader, Stack, Text, ThemeIcon, Tooltip } from '@mantine/core';
import { IconAlertTriangle, IconCheck, IconHourglass, IconPhotoOff, IconRefresh, IconSend, IconTrash, IconX } from '@tabler/icons-react';
import { memo, type ReactNode } from 'react';
import type { PhotoState, PhotoSummary } from '../scan-progress';
import { thumbKey } from '../scan-pictures';
import type { StoredPhoto } from '../scan-session';
import { usePicture } from './pictures';

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Each photo state's colour (the cards' colours: violet being read, orange to review…), what it says and its icon. */
const PHOTO_LOOK: Record<PhotoState, { color: string; text: (s: PhotoSummary) => string }> = {
  waiting: { color: 'gray', text: () => 'Waiting to be scanned' },
  finding: { color: 'violet', text: () => 'Finding its cards…' },
  toRead: { color: 'violet', text: (s) => `${plural(s.cards, 'card')} found: ${s.pending} still to read` },
  reading: { color: 'violet', text: (s) => `Reading its cards: ${s.pending} left` },
  failed: { color: 'red', text: () => 'It couldn’t be scanned' },
  empty: { color: 'gray', text: () => 'No card found' },
  review: { color: 'orange', text: (s) => `${s.review} of its ${plural(s.cards, 'card')} to review` },
  sure: { color: 'green', text: (s) => (s.cards === 1 ? 'Its card is sure' : `All ${s.cards} cards sure`) },
  // Done: grey, its picture faded (green is "sure", still to add).
  sent: { color: 'gray', text: () => 'All added' },
};

/** The picture of a photo whose cards were all added: faded, out of the way. */
const DONE_PICTURE = { filter: 'grayscale(1)', opacity: 0.5 } as const;

/** The icon in the middle of a photo's thumbnail. */
function PhotoStateIcon({ state }: { state: PhotoState }) {
  const color = PHOTO_LOOK[state].color;
  const icon =
    state === 'finding' || state === 'reading' ? (
      <Loader size={14} color="white" />
    ) : state === 'waiting' || state === 'toRead' ? (
      <IconHourglass size={16} />
    ) : state === 'failed' ? (
      <IconX size={16} />
    ) : state === 'empty' ? (
      <IconPhotoOff size={16} />
    ) : state === 'review' ? (
      <IconAlertTriangle size={16} />
    ) : state === 'sent' ? (
      <IconSend size={16} />
    ) : (
      <IconCheck size={16} />
    );
  return (
    <ThemeIcon color={color} radius="xl" size={28} style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', boxShadow: '0 0 0 2px rgba(0, 0, 0, 0.35)' }}>
      {icon}
    </ThemeIcon>
  );
}

export interface PhotoStripProps {
  photos: readonly StoredPhoto[];
  shownId: string | null;
  onShow: (id: string) => void;
  /** Each photo's state (scan-progress.ts photoSummary). */
  summaryOf: (p: StoredPhoto) => PhotoSummary;
  /** Without these the photos can only be looked at (the tab watching another tab's scan). Like `onShow`, they should
   * stay the same from one render to the next (each thumbnail then draws again only when its photo changes). */
  onRetry?: (p: StoredPhoto) => void;
  onRemove?: (id: string) => void;
  /** Shown after the last thumbnail (the Scanner page's "Drop more photos here"). */
  end?: ReactNode;
}

/** The scan's photos as thumbnails: each one's state at a glance (its border's colour and the icon in its middle). */
export function PhotoStrip({ photos, shownId, onShow, summaryOf, onRetry, onRemove, end }: PhotoStripProps) {
  return (
    <Group gap="xs">
      {photos.map((p) => (
        <PhotoThumb key={p.id} p={p} sum={summaryOf(p)} shown={p.id === shownId} onShow={onShow} onRetry={onRetry} onRemove={onRemove} />
      ))}
      {end}
    </Group>
  );
}

interface PhotoThumbProps {
  p: StoredPhoto;
  sum: PhotoSummary;
  shown: boolean;
  onShow: (id: string) => void;
  onRetry?: (p: StoredPhoto) => void;
  onRemove?: (id: string) => void;
}

/**
 * One photo's thumbnail. It draws again only when its photo, state or "shown" changes: the photo and its summary are
 * the same objects while they don't change (scan-session.ts keepUnchanged, scan-progress.ts photoSummary), and the
 * handlers stay the same.
 */
const PhotoThumb = memo(function PhotoThumb({ p, sum, shown, onShow, onRetry, onRemove }: PhotoThumbProps) {
  // Its small thumbnail once made (never the full photo: decoding them all for the strip held the page's frames).
  const src = usePicture(p.thumb ? thumbKey(p.id) : null);
  const look = PHOTO_LOOK[sum.state];
  const line = sum.state === 'review' ? `${sum.review} to review` : sum.state === 'toRead' || sum.state === 'reading' ? `${sum.pending} to read` : sum.state === 'sure' ? 'all sure' : sum.state === 'sent' ? 'all added' : null;
  return (
    <Tooltip label={`${p.name} · ${look.text(sum)}`} withinPortal openDelay={300}>
      <Card
        padding={4}
        withBorder
        onClick={() => onShow(p.id)}
        style={{
          cursor: 'pointer',
          borderWidth: 2,
          borderColor: `var(--mantine-color-${look.color}-6)`,
          outline: shown ? '2px solid var(--mantine-color-blue-4)' : undefined,
          outlineOffset: 2,
        }}
      >
        <Stack gap={2} align="center">
          <Box pos="relative">
            {src ? (
              <Image src={src} h={64} w={86} fit="cover" radius={3} alt={p.name} decoding="async" style={sum.state === 'sent' ? DONE_PICTURE : undefined} />
            ) : (
              <Box w={86} h={64} bg="var(--mantine-color-default-hover)" role="img" aria-label={p.name} style={{ borderRadius: 3 }} />
            )}
            <PhotoStateIcon state={sum.state} />
          </Box>
          <Group gap={4}>
            <Badge size="xs" variant="light" color={look.color}>
              {sum.state === 'waiting' ? 'waiting' : sum.state === 'finding' ? 'scanning' : sum.state === 'failed' ? 'failed' : sum.state === 'empty' ? 'no card' : plural(sum.cards, 'card')}
            </Badge>
            {onRetry && p.status === 'failed' && (
              <Tooltip label="Try again" withinPortal>
                <ActionIcon
                  size="xs"
                  variant="subtle"
                  aria-label="Try again"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRetry(p);
                  }}
                >
                  <IconRefresh size={12} />
                </ActionIcon>
              </Tooltip>
            )}
            {onRemove && (
              <ActionIcon
                size="xs"
                variant="subtle"
                color="red"
                aria-label="Remove photo"
                onClick={(e) => {
                  e.stopPropagation();
                  onRemove(p.id);
                }}
              >
                <IconTrash size={12} />
              </ActionIcon>
            )}
          </Group>
          {line && (
            <Text size="xs" c={`${look.color}.6`} lh={1.1}>
              {line}
            </Text>
          )}
        </Stack>
      </Card>
    </Tooltip>
  );
});
