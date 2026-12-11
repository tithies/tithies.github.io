/**
 * What a scanned card's row in the table and its editor floating on the photo (ScanCardPanel) share: its number in
 * its colour, its cut-out (upright), what it's taken for and why, how its print was found with "Pick print", and its
 * language and finish. `readOnly` (the tab that watches another tab's scan, ScanWatch) shows the values without the
 * buttons.
 */
import { ActionIcon, Badge, Box, Button, HoverCard, Image, Kbd, Loader, Stack, Text, Tooltip } from '@mantine/core';
import { IconCheck, IconHandClick, IconTrash } from '@tabler/icons-react';
import type { CSSProperties } from 'react';
import { LANGUAGE_LABELS } from '@/lib/cards/languages';
import type { Finish } from '@/lib/cards/types';
import { finishLabel, isShiny } from '@/lib/format';
import { ScryfallText } from '@/lib/ui/ScryfallLink';
import { cornerCovered } from '../print-check';
import { canConfirm, cardFinish, cardLang, cardStatus, chosenPrint, finishDoubt, finishesOf, langPrintOf, langPrintWanted, nameDoubt, reviewWhy, sameArtPrints, shownPrint, type CardStatus } from '../scan-export';
import type { StoredCard } from '../scan-session';
import { finishHow, langLabel, nameDoubtDetail, nameReadDetail, printHow, type Checking } from './card-words';
import { LazySelect } from './LazySelect';

export { STATUS_LABEL, statusWhy, type Checking } from './card-words';

export const STATUS_COLOR: Record<CardStatus, string> = { pending: 'violet', sure: 'green', review: 'orange', unknown: 'red', user: 'blue' };
/** A card's status, and whether it's being worked on (checked, or named again at new corners): its colour and ring. */
export interface CardLook {
  status: CardStatus;
  busy: boolean;
}
/** A change to a card (the user's correction). */
export type CardChange = (c: StoredCard) => StoredCard;

/** A card's number in its colour; a spinning ring around it while the card is being checked or named again. */
export function CardNumber({ n, color, busy }: { n: number; color: string; busy: boolean }) {
  return (
    <Box pos="relative" w={34} h={34} style={{ display: 'grid', placeItems: 'center', flexShrink: 0 }}>
      {busy && <Loader size={34} color="violet" pos="absolute" top={0} left={0} />}
      <Badge color={color} variant="filled" size="lg" circle>
        {n}
      </Badge>
    </Box>
  );
}

export { cutKey } from '../scan-pictures';

/** The style that draws a card's cut-out upright (turned back when the search matched it turned). */
export const upright = (c: StoredCard): CSSProperties | undefined => (c.result.turned ? { transform: 'rotate(180deg)' } : undefined);

/** A cut-out's height for its width (488 × 680). */
const CUT_RATIO = 680 / 488;

/**
 * The card as it is in the photo, upright: the cut-out follows its corners' order (the short side on top), so a card
 * the search matched turned (upside down in the photo) is turned back. `zoom`: hovering shows it large. Until its
 * picture is read (`src`), a box of its size.
 */
export function Cutout({ c, src, w, zoom, radius = 3 }: { c: StoredCard; src: string | undefined; w: number; zoom?: boolean; radius?: number }) {
  const turn = upright(c);
  if (!src) return <Box w={w} h={Math.round(w * CUT_RATIO)} bg="var(--mantine-color-default-hover)" style={{ borderRadius: radius }} />;
  const img = <Image src={src} w={w} radius={radius} alt={`Card ${c.n} in the photo`} style={turn} decoding="async" />;
  if (!zoom) return img;
  return (
    <HoverCard openDelay={150} position="right" shadow="md" withinPortal>
      <HoverCard.Target>
        <div style={{ width: w }}>{img}</div>
      </HoverCard.Target>
      <HoverCard.Dropdown p={4}>
        <Image src={src} w={244} radius="md" alt={`Card ${c.n} in the photo`} style={turn} />
      </HoverCard.Dropdown>
    </HoverCard>
  );
}

const LANGUAGES = Object.entries(LANGUAGE_LABELS).map(([value, label]) => ({ value, label }));

/** A text with more to read on hover (its tooltip): dotted underline, like "In the photo". */
const HINTED: CSSProperties = { textDecoration: 'underline dotted', textUnderlineOffset: 2, cursor: 'help' };

/** The card it's taken for (name, set and number, and the print's language when not English), and what's in doubt about it. */
export function CardName({ c }: { c: StoredCard }) {
  const print = chosenPrint(c);
  // Its print in its language when there is one: its Scryfall page.
  const shown = shownPrint(c);
  const doubt = nameDoubt(c);
  return (
    <Stack gap={0} style={{ minWidth: 0 }}>
      <Text size="sm" fw={600}>
        {print?.name ?? 'Not recognized'}
      </Text>
      {shown && (
        <ScryfallText print={shown} size="xs" c="dimmed">
          {shown.setName} · {shown.set.toUpperCase()} #{shown.cn}
          {shown.lang && shown.lang !== 'en' ? ` · ${langLabel(shown.lang)}` : ''}
        </ScryfallText>
      )}
      {doubt && (
        <Tooltip label={nameDoubtDetail(print?.name, doubt)} multiline w={340} withinPortal>
          <Text size="xs" c={doubt.level === 'unknown' ? 'red' : 'orange'} style={HINTED}>
            {doubt.level === 'unknown' ? 'Probably not this card' : 'Not sure it’s this card'}
          </Text>
        </Tooltip>
      )}
      {c.check?.name && !c.edit?.print && (
        <Tooltip label={nameReadDetail(c)} multiline w={320} withinPortal>
          <Text size="xs" c={c.check.name.how === 'code' ? undefined : 'orange'} style={HINTED}>
            {c.check.name.how === 'code' ? 'Name read on the card' : 'Name read on the card: check it'}
          </Text>
        </Tooltip>
      )}
      {c.sentAt && (
        <Badge size="xs" color="gray" variant="light">
          Added
        </Badge>
      )}
    </Stack>
  );
}

export { canConfirm, confirmPick } from '../scan-export';

/** The key that says "That's right" for the selected card (ScanPage). */
export const CONFIRM_KEY = 'Y';

/**
 * How the print was found, and "Pick print" (none when read-only). When the card is orange or red, the button is what
 * to do next: filled in the card's colour, larger, saying "Pick the right card" or "Pick the right print"; not when
 * only its finish is in doubt (the Finish field is what to do then: FinishSelect). `onConfirm` (the card's panel on
 * the photo): "That's right" beside it, to keep the card and print shown as they are.
 */
export function PrintHow({ c, checking, onPickPrint, onConfirm }: { c: StoredCard; checking: Checking; onPickPrint?: () => void; onConfirm?: () => void }) {
  const how = printHow(c, checking);
  const same = sameArtPrints(c).length;
  const status = cardStatus(c, { checking: checking !== 'off' });
  const ask = status === 'unknown' || (status === 'review' && reviewWhy(c) !== 'finish');
  // The card itself may be wrong (not only its print): its picture matched it only a little, or its name was read.
  const cardInDoubt = !!nameDoubt(c) || (!!c.check?.name && c.check.name.how !== 'code');
  const label = ask
    ? cardInDoubt
      ? 'Pick the right card'
      : same > 1
        ? `Pick the right print (${same} with this art)`
        : 'Pick the right print'
    : nameDoubt(c)
      ? 'Pick card or print'
      : same > 1
        ? `Pick print (${same} with this art)`
        : 'Pick print';
  return (
    <Stack gap={ask ? 4 : 2} align="flex-start">
      <Tooltip label={how.detail} disabled={!how.detail} multiline w={380} withinPortal>
        <Text size="xs" c={how.color} style={how.detail ? HINTED : undefined}>
          {how.text}
        </Text>
      </Tooltip>
      {/* No tooltip on the button: the text above says why and what to do (the user's wish, 2026-12-03). */}
      {onPickPrint && (
        <Button
          size={ask ? 'xs' : 'compact-xs'}
          variant={ask ? 'filled' : 'light'}
          color={ask ? STATUS_COLOR[status] : undefined}
          leftSection={ask ? <IconHandClick size={16} /> : undefined}
          onClick={onPickPrint}
        >
          {label}
        </Button>
      )}
      {onConfirm && canConfirm(c, status) && (
        <Button size="xs" variant="light" color={STATUS_COLOR.user} leftSection={<IconCheck size={16} />} onClick={onConfirm}>
          That’s right <Kbd size="xs" ml={6}>{CONFIRM_KEY}</Kbd>
        </Button>
      )}
    </Stack>
  );
}

/** The card's language (read-only without `onEdit`). No tooltip on the field: it covered the list of languages when
 * open (the user's point, 2026-12-03, on the Finish field). */
export function LanguageSelect({ c, onEdit, w = 150 }: { c: StoredCard; onEdit?: (change: CardChange) => void; w?: number }) {
  return (
    <LazySelect
      size="xs"
      w={w}
      data={LANGUAGES}
      value={cardLang(c)}
      allowDeselect={false}
      searchable={!!onEdit}
      readOnly={!onEdit}
      aria-label="Language"
      onChange={(v) => v && onEdit?.((x) => ({ ...x, edit: { ...x.edit, lang: v } }))}
      comboboxProps={{ withinPortal: true }}
    />
  );
}

/**
 * When the card's print can't be shown or added in the card's language: Scryfall has no such print (the language may
 * be misread), or Moxfield has no card for it. It's then the print's own language, with the Language field set.
 */
export function LangPrintNote({ c }: { c: StoredCard }) {
  const want = langPrintWanted(c);
  const lp = langPrintOf(c);
  if (!want || !lp) return null;
  const lang = langLabel(want.lang);
  const own = langLabel(chosenPrint(c)?.lang ?? 'en');
  const where = `${want.set.toUpperCase()} #${want.cn}`;
  if (lp.scryfallId === null)
    return (
      <Tooltip label={`${where} wasn't printed in ${lang}: it's shown and added as the ${own} print, its language set to ${lang}. If the card isn't ${lang}, change its language.`} multiline w={300} withinPortal>
        <Text size="xs" c="orange">
          No {lang} print of it
        </Text>
      </Tooltip>
    );
  if (lp.moxfieldId === null)
    return (
      <Tooltip label={`Moxfield doesn't have the ${lang} ${where}: it's added as the ${own} print, its language set to ${lang}.`} multiline w={300} withinPortal>
        <Text size="xs" c="dimmed">
          Not on Moxfield in {lang}
        </Text>
      </Tooltip>
    );
  return null;
}

/**
 * The card's finish, among those its print exists in (read-only without `onEdit`). When its foil mark couldn't be
 * read, it's what to do next, like "Pick the right print" for a print: bordered and tinted orange, with
 * "Foil or not? Pick the finish" above it (why on hover), and picking the finish shown confirms it.
 */
export function FinishSelect({ c, onEdit, w = 110 }: { c: StoredCard; onEdit?: (change: CardChange) => void; w?: number }) {
  const finishes = finishesOf(chosenPrint(c));
  const how = finishHow(c);
  const unsure = !!finishDoubt(c);
  // The why on the orange text above the field, like the print's (the user's wish, 2026-12-03): a tooltip on the field
  // covered its list of finishes when open.
  return (
    <Stack gap={2}>
      {unsure && (
        <Tooltip label={how} disabled={!how} multiline w={280} withinPortal>
          <Text size="xs" c="orange" fw={600} style={HINTED}>
            {cornerCovered(c.check?.marks) ? 'Corner covered: pick the finish' : 'Foil or not? Pick the finish'}
          </Text>
        </Tooltip>
      )}
      <FinishInput c={c} onEdit={onEdit} w={w} finishes={finishes} unsure={unsure} />
    </Stack>
  );
}

/** The finish field in doubt: as visible as the print's button then (a ring on the border: a 2 px border alone is drawn
 * 1 pixel wide in a zoomed-out page). */
const UNSURE_INPUT: CSSProperties = {
  borderColor: 'var(--mantine-color-orange-6)',
  boxShadow: '0 0 0 1px var(--mantine-color-orange-6)',
  background: 'var(--mantine-color-orange-light)',
  fontWeight: 600,
};

function FinishInput({ c, onEdit, w, finishes, unsure }: { c: StoredCard; onEdit?: (change: CardChange) => void; w: number; finishes: Finish[]; unsure: boolean }) {
  const value = cardFinish(c);
  return (
    <LazySelect
      size="xs"
      w={w}
      data={finishes.map((f) => ({ value: f, label: finishLabel(f) }))}
      value={value}
      allowDeselect={false}
      readOnly={!onEdit}
      disabled={!!onEdit && finishes.length < 2}
      aria-label="Finish"
      // In doubt, the hand (what to do); else a foil's ✦.
      leftSection={unsure && onEdit ? <IconHandClick size={14} color="var(--mantine-color-orange-6)" /> : isShiny(value) ? <span className="ti-foil-text">✦</span> : undefined}
      leftSectionWidth={(unsure && onEdit) || isShiny(value) ? 24 : undefined}
      styles={unsure ? { input: UNSURE_INPUT } : undefined}
      // Every pick, not only a change: in doubt, the finish shown may be the right one, and picking it settles it.
      onOptionSubmit={(v) => (unsure || v !== value) && onEdit?.((x) => ({ ...x, edit: { ...x.edit, finish: v as Finish } }))}
      comboboxProps={{ withinPortal: true }}
    />
  );
}

/** Deletes the card: its row and outline go at once (nothing asks first, by the user's choice). */
export function DeleteCard({ onDelete, label }: { onDelete: () => void; label?: boolean }) {
  return (
    <Tooltip label="Delete: not a card, or found twice" withinPortal>
      {label ? (
        <Button size="compact-xs" variant="subtle" color="red" leftSection={<IconTrash size={12} />} onClick={onDelete}>
          Delete
        </Button>
      ) : (
        <ActionIcon variant="subtle" color="red" onClick={onDelete} aria-label="Delete card">
          <IconTrash size={16} />
        </ActionIcon>
      )}
    </Tooltip>
  );
}
