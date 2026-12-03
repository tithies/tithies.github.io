/**
 * What a scanned card's row in the table and its editor floating on the photo (ScanCardPanel) share: its number in
 * its colour, its cut-out (upright), what it's taken for and why, how its print was found with "Pick print", and its
 * language and finish. `readOnly` (the tab that watches another tab's scan, ScanWatch) shows the values without the
 * buttons.
 */
import { ActionIcon, Badge, Box, Button, HoverCard, Image, Loader, Select, Stack, Text, Tooltip } from '@mantine/core';
import { IconHandClick, IconTrash } from '@tabler/icons-react';
import type { CSSProperties } from 'react';
import { LANGUAGE_LABELS } from '@/lib/cards/languages';
import type { Finish } from '@/lib/cards/types';
import { finishLabel, isShiny } from '@/lib/format';
import { ScryfallText } from '@/lib/ui/ScryfallLink';
import { cardFinish, cardLang, cardStatus, chosenPrint, doubtTwins, finishDoubt, finishesOf, langPrintOf, langPrintWanted, nameDoubt, printDoubt, readFinish, reviewWhy, sameArtPrints, shownPrint, type CardStatus } from '../scan-export';
import { needsCheck } from '../scan-queue';
import type { StoredCard } from '../scan-session';

export const STATUS_COLOR: Record<CardStatus, string> = { pending: 'violet', sure: 'green', review: 'orange', unknown: 'red', user: 'blue' };
export const STATUS_LABEL: Record<CardStatus, string> = { pending: 'Being checked', sure: 'Sure', review: 'To review', unknown: 'Not recognized', user: 'Corrected by you' };

/** The check on a photo's cards: running now, waiting for its turn, or off (nothing is read). */
export type Checking = 'now' | 'waiting' | 'off';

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

/**
 * The key of a card's cut-out for its picture's address (useBlobUrls): the cut-out changes only with the card's corners,
 * so a card read again from storage (a new Blob) keeps its address.
 */
export const cutKey = (photoId: string, c: StoredCard) => `${photoId}:${c.n}:${c.quad.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).join(';')}`;

/** The style that draws a card's cut-out upright (turned back when the search matched it turned). */
export const upright = (c: StoredCard): CSSProperties | undefined => (c.result.turned ? { transform: 'rotate(180deg)' } : undefined);

/**
 * The card as it is in the photo, upright: the cut-out follows its corners' order (the short side on top), so a card
 * the search matched turned (upside down in the photo) is turned back. `zoom`: hovering shows it large.
 */
export function Cutout({ c, src, w, zoom }: { c: StoredCard; src: string; w: number; zoom?: boolean }) {
  const turn = upright(c);
  const img = <Image src={src} w={w} radius={3} alt={`Card ${c.n} in the photo`} style={turn} />;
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

/** Why a decided print still needs a look, for its row. */
const DOUBT_DETAIL = {
  picture: 'Chosen from the picture only: its bottom line couldn’t be read, and its prints look alike. It’s usually right: check the set symbol, the bottom line and any stamp.',
  twin: 'A promo-stamped or The List version of this print looks the same in the photo, and its marks couldn’t be seen: check for a stamp in the art or the List’s icon at the bottom left.',
  promo: 'Its bottom line was read, but a special promo of this print shows the same one: a store or event stamp, or a foil treatment (halo, surge…), which the scanner can’t tell apart. Check the art for a stamp, and the foil.',
  small: 'The card is small in the photo, so its bottom line may be misread: check its set symbol and bottom line, or take a closer photo.',
  marks: 'What the card shows (a stamp, The List’s icon, the ★) matches none of the prints with this art: check the print.',
};

/** What the marks decided, in plain words (print-check.ts byMarks). */
const MARK_WORDS: Record<string, string> = {
  'stamp seen': 'promo stamp seen',
  'no stamp': 'no promo stamp',
  'date seen': 'date stamp seen',
  'no date': 'no date stamp',
  'serial seen': 'serial number seen',
  'no serial': 'no serial number',
  'list seen': 'The List’s icon seen',
  'no list': 'no List icon',
  '★ read': '★ read (foil)',
  '• read': '• read (non-foil)',
  'shooting star seen': 'shooting star seen (foil)',
};
const marksText = (marks: string[] | undefined) => (marks?.length ? `Seen on the card: ${marks.map((m) => MARK_WORDS[m] ?? m).join(', ')}.` : undefined);
const joinDetail = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(' ') || undefined;

/** How the card's print was found, and the text behind it. */
export function printHow(c: StoredCard, checking: Checking): { text: string; color?: string; detail?: string } {
  if (c.edit?.print) return { text: 'Picked by you', color: 'blue' };
  const p = c.check?.print;
  const read = p?.read?.text ? `Read: “${p.read.text.slice(-60)}”` : undefined;
  const doubt = printDoubt(c);
  if (doubt) {
    const twins = doubtTwins(c);
    const also = twins.length ? `It could also be: ${twins.map((h) => `${h.setName} #${h.cn}`).join(', ')}.` : undefined;
    return { text: 'Unsure: check the print', color: 'orange', detail: joinDetail(DOUBT_DETAIL[doubt], also) };
  }
  if (p) {
    switch (p.how) {
      case 'only print':
        return { text: 'Only print with this artwork' };
      case 'read':
        return { text: 'Read on the card', detail: read };
      case 'read + checked':
        return { text: 'Read, then compared', detail: joinDetail(read, marksText(p.marks)) };
      case 'marked':
        return { text: 'Told apart by its marks', detail: marksText(p.marks) };
      case 'read + marked':
        return { text: 'Read on the card, with its marks', detail: joinDetail(read, marksText(p.marks)) };
      case 'marked + checked':
        return { text: 'Its marks, then compared', detail: joinDetail(marksText(p.marks), p.margin !== undefined ? `Lead ${p.margin.toFixed(3)}` : undefined) };
      case 'checked':
      case 'checked: kept':
        return { text: 'Compared with the prints', detail: joinDetail(marksText(p.marks), p.margin !== undefined ? `Lead ${p.margin.toFixed(3)}` : undefined) };
      case 'unsure':
        return { text: 'Unsure: pick the print', color: 'orange', detail: read };
      default:
        return { text: 'Best match', detail: read };
    }
  }
  if (sameArtPrints(c).length < 2) return { text: 'Only print with this artwork' };
  if (!needsCheck(c)) return { text: 'Best match' };
  return checking === 'now' ? { text: 'Checking…', color: 'dimmed' } : checking === 'waiting' ? { text: 'Waiting for its check', color: 'dimmed' } : { text: 'Not checked', color: 'orange' };
}

/** Why a card has its colour, for its number's tooltip: what's wrong when it's orange or red. */
export function statusWhy(c: StoredCard, status: CardStatus): string {
  if (status === 'unknown') return 'Not recognized: probably not this card';
  if (status !== 'review') return STATUS_LABEL[status];
  if (nameDoubt(c)) return 'To review: not sure it’s this card';
  if (c.check?.name?.how === 'name line') return 'To review: its name was read on the card, check it';
  if (reviewWhy(c) === 'finish') return 'To review: its finish couldn’t be read';
  return 'To review: its print isn’t sure';
}

/** The card's name in doubt: what the photo looks like, the other close cards, and what to do. */
function doubtDetail(name: string | undefined, doubt: NonNullable<ReturnType<typeof nameDoubt>>): string {
  const also = doubt.others.slice(0, 3).map((h) => h.name);
  const close = also.length ? ` Also close: ${also.join(', ')}.` : '';
  return doubt.level === 'unknown'
    ? `Nothing matches this card well: the closest is ${name ?? '?'}.${close} Pick the right one in “Pick card or print”.`
    : `The photo looks most like ${name ?? '?'}, but not clearly.${close} If it’s another card, pick it in “Pick card or print”.`;
}

/** What the check read to name the card, and what the picture alone matched. */
function nameReadDetail(c: StoredCard): string {
  const n = c.check?.name;
  if (!n) return '';
  const pictured = (c.result.more ?? c.result.candidates)[0]?.name;
  const what = n.how === 'code' ? `Set code and number read: “${n.read.slice(-60)}”` : `Name read: “${n.read}” (check it)`;
  return pictured ? `${what}. The picture alone matched ${pictured}.` : what;
}

function langHow(c: StoredCard): string | undefined {
  if (c.edit?.lang) return 'Set by you';
  const l = c.check?.language;
  if (!l) return undefined;
  if (l.how === 'nothing read') return 'Nothing readable: English by default';
  if (l.how.startsWith('words')) return 'From the card’s words';
  if (l.how.startsWith('script')) return 'From the card’s script';
  if (l.how.startsWith('code')) return 'From the bottom line’s language code';
  if (l.how === 'name') return 'From the card’s name';
  return l.how;
}

const langLabel = (lang: string) => LANGUAGE_LABELS[lang] ?? lang.toUpperCase();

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
        <Tooltip label={doubtDetail(print?.name, doubt)} multiline w={340} withinPortal>
          <Text size="xs" c={doubt.level === 'unknown' ? 'red' : 'orange'}>
            {doubt.level === 'unknown' ? 'Probably not this card' : 'Not sure it’s this card'}
          </Text>
        </Tooltip>
      )}
      {c.check?.name && !c.edit?.print && (
        <Tooltip label={nameReadDetail(c)} multiline w={320} withinPortal>
          <Text size="xs" c={c.check.name.how === 'code' ? undefined : 'orange'}>
            Name read on the card
          </Text>
        </Tooltip>
      )}
      {c.sentAt && (
        <Badge size="xs" color="teal" variant="light">
          Sent
        </Badge>
      )}
    </Stack>
  );
}

/**
 * How the print was found, and "Pick print" (none when read-only). When the card is orange or red, the button is what
 * to do next: filled in the card's colour, larger, saying "Pick the right card" or "Pick the right print"; not when
 * only its finish is in doubt (the Finish field is what to do then: FinishSelect).
 */
export function PrintHow({ c, checking, onPickPrint }: { c: StoredCard; checking: Checking; onPickPrint?: () => void }) {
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
      <Tooltip label={how.detail} disabled={!how.detail} multiline w={320} withinPortal>
        <Text size="xs" c={how.color}>
          {how.text}
        </Text>
      </Tooltip>
      {onPickPrint && (
        <Tooltip label="The one it's taken for is outlined: pick it if it's right. The card then turns blue." disabled={!ask} multiline w={280} withinPortal>
          <Button
            size={ask ? 'xs' : 'compact-xs'}
            variant={ask ? 'filled' : 'light'}
            color={ask ? STATUS_COLOR[status] : undefined}
            leftSection={ask ? <IconHandClick size={16} /> : undefined}
            onClick={onPickPrint}
          >
            {label}
          </Button>
        </Tooltip>
      )}
    </Stack>
  );
}

/** The card's language (read-only without `onEdit`). */
export function LanguageSelect({ c, onEdit, w = 150 }: { c: StoredCard; onEdit?: (change: CardChange) => void; w?: number }) {
  const how = langHow(c);
  return (
    <Tooltip label={how} disabled={!how} withinPortal>
      <Select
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
    </Tooltip>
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

/** How the card's finish was found (its marks, print-check.ts finishOf), for its tooltip. */
function finishHow(c: StoredCard): string | undefined {
  if (c.edit?.finish) return 'Set by you';
  const r = readFinish(c);
  switch (r?.how) {
    case '★ read':
      return '★ read on the card: foil';
    case '• read':
      return '• read on the card: non-foil';
    case 'shooting star seen':
      return 'Shooting star seen: foil';
    case 'only finish':
      return 'Its print exists only in this finish';
    case 'unread':
      return 'Unsure: check the finish. Its ★ (foil) or • (non-foil) on the bottom line couldn’t be read: pick the card’s finish here, even if it’s the one shown. The card then turns blue.';
    case 'default':
      return 'Its frame doesn’t show the finish: set it if the card is foil';
    default:
      return undefined;
  }
}

/**
 * The card's finish, among those its print exists in (read-only without `onEdit`). When its foil mark couldn't be
 * read, it's what to do next, like "Pick the right print" for a print: bordered and tinted orange, with
 * "Unsure: check the finish" under it, and picking the finish shown confirms it.
 */
export function FinishSelect({ c, onEdit, w = 110 }: { c: StoredCard; onEdit?: (change: CardChange) => void; w?: number }) {
  const finishes = finishesOf(chosenPrint(c));
  const how = finishHow(c);
  const unsure = !!finishDoubt(c);
  return (
    <Tooltip label={how} disabled={!how} multiline w={280} withinPortal>
      <Stack gap={2}>
        <FinishInput c={c} onEdit={onEdit} w={w} finishes={finishes} unsure={unsure} />
        {unsure && (
          <Text size="xs" c="orange" fw={600}>
            Unsure: check the finish
          </Text>
        )}
      </Stack>
    </Tooltip>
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
    <Select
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
