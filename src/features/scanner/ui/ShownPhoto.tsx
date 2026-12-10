import { Button, Group, Kbd, Loader, Stack, Text } from '@mantine/core';
import { IconPlus } from '@tabler/icons-react';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import type { Quad } from '../geometry';
import type { LabelCard } from '../labels';
import { cardStatus, chosenPrint } from '../scan-export';
import type { StoredPhoto } from '../scan-session';
import { LabelEditor } from './LabelEditor';
import { usePicture } from './pictures';
import { STATUS_COLOR, type CardChange, type CardLook, type Checking } from './ScanCardParts';
import { ScanCardPanel } from './ScanCardPanel';
import { ScanTable } from './ScanTable';

/** What the Scanner page does with the shown photo and its cards (none in the tab watching another tab's scan). The
 * page keeps the same object from one render to the next. */
export interface ShownPhotoActions {
  /** A card's corners moved (its number), or a missed card's 4 corners clicked (null): it's named again there. */
  outline: (photoId: string, quad: Quad, n: number | null) => void;
  edit: (photoId: string, n: number, change: CardChange) => void;
  remove: (photoId: string, n: number) => void;
  pickPrint: (n: number) => void;
  setAdding: (adding: boolean | ((was: boolean) => boolean)) => void;
}

export interface ShownPhotoProps {
  photo: StoredPhoto;
  /** The page is shown (it's kept running behind the dashboard's other pages): the card's floating panel only then. */
  visible: boolean;
  checking: Checking;
  /** scan-queue.ts recheckKey(): the cards' statuses depend on it. */
  recheck: number;
  selected: number | null;
  onSelect: (n: number | null) => void;
  /** Cards being named again at new corners, and those corners (keys photo id:number). */
  renaming?: ReadonlySet<string>;
  moved?: ReadonlyMap<string, Quad>;
  actions?: ShownPhotoActions;
  /** Placing a missed card's corners. */
  adding?: boolean;
  /** Cards being named again at new corners (a spinner by "Add a missed card"). */
  editing?: boolean;
}

const NO_RENAMING: ReadonlySet<string> = new Set();
const NO_MOVED: ReadonlyMap<string, Quad> = new Map();
const numberOf = (c: LabelCard) => Number(c.id);
const NO_LOOK = 'var(--mantine-color-gray-5)';
const HELP_EDIT =
  "Point at a card to see what it's taken for and change it; click it to keep its panel open, and drag its corners to fix its outline (it's named again). Ctrl and the mouse wheel zoom, dragging moves the photo, and O hides the outlines.";
const HELP_WATCH = "Point at a card to see what it's taken for. Ctrl and the mouse wheel zoom, dragging moves the photo, and O hides the outlines.";
const HELP_WAITING = 'Ctrl and the mouse wheel zoom, and dragging moves the photo.';
const NO_CARDS: LabelCard[] = [];

/** A photo's size: stored once it's named (0 × 0 before), else its picture's, once loaded. */
function usePhotoSize(src: string | undefined, width: number, height: number): { width: number; height: number } | null {
  const known = width > 0 && height > 0;
  const [read, setRead] = useState<{ src: string; width: number; height: number } | null>(null);
  useEffect(() => {
    if (known || !src) return;
    let live = true;
    const img = new window.Image();
    img.onload = () => live && setRead({ src, width: img.naturalWidth, height: img.naturalHeight });
    img.src = src;
    return () => {
      live = false;
      img.onload = null;
    };
  }, [known, src]);
  if (known) return { width, height };
  return read && read.src === src ? read : null;
}

/**
 * The photo shown on the Scanner page: its name, the photo with its cards' outlines (LabelEditor) and their table. The
 * page draws it again only when its own props change, not on another photo's change; the row under the pointer is kept
 * here, so moving over the table draws only this (it used to draw the whole page, every thumbnail included).
 */
export const ShownPhoto = memo(function ShownPhoto({ photo, visible, checking, recheck, selected, onSelect, renaming = NO_RENAMING, moved = NO_MOVED, actions, adding = false, editing = false }: ShownPhotoProps) {
  /** The card whose row is under the pointer: tinted on the photo. */
  const [rowHover, setRowHover] = useState<number | null>(null);
  const id = photo.id;
  const src = usePicture(id);
  const size = usePhotoSize(src, photo.width, photo.height);
  // Each card's status and ring, once per change (the outlines, the rows and the panel use them).
  const looks = useMemo(() => {
    const out = new Map<number, CardLook>();
    for (const c of photo.cards) {
      const status = cardStatus(c, { checking: checking !== 'off' });
      out.set(c.n, { status, busy: status === 'pending' || renaming.has(`${id}:${c.n}`) });
    }
    return out;
    // `recheck`: the statuses depend on it (cardStatus reads it).
  }, [photo, id, checking, renaming, recheck]); // eslint-disable-line react-hooks/exhaustive-deps
  const labelCards = useMemo<LabelCard[]>(
    () =>
      photo.cards.map((c) => {
        const pr = chosenPrint(c);
        // A moved outline stays where it was dropped while the card is named again.
        return { id: String(c.n), name: pr?.name ?? '?', set: pr?.set, cn: pr?.cn, quad: moved.get(`${id}:${c.n}`) ?? c.quad };
      }),
    [photo, id, moved],
  );
  const colorOf = useCallback((l: LabelCard) => {
    const look = looks.get(Number(l.id));
    return look ? `var(--mantine-color-${STATUS_COLOR[look.status]}-6)` : NO_LOOK;
  }, [looks]);
  const busyOf = useCallback((l: LabelCard) => !!looks.get(Number(l.id))?.busy, [looks]);
  const selectCard = useCallback((cardId: string | null) => onSelect(cardId === null ? null : Number(cardId)), [onSelect]);
  // The page's actions for this photo's cards, by card number.
  const edit = useMemo(
    () =>
      actions && {
        card: (n: number, change: CardChange) => actions.edit(id, n, change),
        remove: (n: number) => actions.remove(id, n),
        quad: (cardId: string, quad: Quad) => actions.outline(id, quad, Number(cardId)),
        added: (quad: Quad) => {
          actions.setAdding(false);
          actions.outline(id, quad, null);
        },
      },
    [actions, id],
  );
  const panel = useCallback(
    (cardId: string) => {
      const c = photo.cards.find((x) => String(x.n) === cardId);
      const look = c && looks.get(c.n);
      return c && look ? <ScanCardPanel c={c} photoId={id} status={look.status} busy={look.busy} checking={checking} onEdit={edit?.card} onDelete={edit?.remove} onPickPrint={actions?.pickPrint} /> : null;
    },
    [photo, id, looks, checking, edit, actions],
  );

  return (
    <Stack gap="xs">
      <Group justify="space-between">
        <Text size="sm" fw={600}>
          {photo.name}
          {photo.status === 'failed' && (
            <Text span c="red" size="sm" fw={400}>
              {' '}
              · couldn't be scanned{actions ? ': try again (↻ on its thumbnail), or use another photo' : ''}
            </Text>
          )}
        </Text>
        {actions && photo.status === 'named' && (
          <Group gap="xs">
            {editing && <Loader size="xs" />}
            <Button size="xs" variant={adding ? 'filled' : 'light'} leftSection={<IconPlus size={14} />} onClick={() => actions.setAdding((a) => !a)}>
              {adding ? 'Click its 4 corners… (Esc stops)' : 'Add a missed card'} <Kbd ml={4}>A</Kbd>
            </Button>
          </Group>
        )}
      </Group>
      {photo.status === 'named' ? (
        <>
          <Text size="xs" c="dimmed">
            {actions ? HELP_EDIT : HELP_WATCH}
          </Text>
          <LabelEditor
            src={src}
            width={photo.width}
            height={photo.height}
            cards={labelCards}
            colorOf={colorOf}
            busy={busyOf}
            numberOf={numberOf}
            selected={selected === null ? null : String(selected)}
            onSelect={selectCard}
            highlighted={rowHover === null ? null : String(rowHover)}
            // Behind another dashboard page, no panel floats over it.
            panel={visible ? panel : undefined}
            editable={!!actions}
            onQuadChange={edit?.quad}
            adding={adding}
            onAdded={edit?.added}
          />
          <ScanTable photo={photo} looks={looks} selected={selected} onSelect={onSelect} onHover={setRowHover} onEdit={edit?.card} onDelete={edit?.remove} onPickPrint={actions?.pickPrint} checking={checking} />
        </>
      ) : (
        // Not named yet (waiting, being read, or failed): the same frame to zoom in, without outlines.
        size && (
          <>
            <Text size="xs" c="dimmed">
              {HELP_WAITING}
            </Text>
            <LabelEditor src={src} width={size.width} height={size.height} cards={NO_CARDS} colorOf={colorOf} selected={null} onSelect={selectCard} editable={false} />
          </>
        )
      )}
    </Stack>
  );
});
