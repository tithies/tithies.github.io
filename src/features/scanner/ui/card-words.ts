/**
 * What a scanned card's row and panel say about it, in plain words (no React: tested on its own): how its print was
 * found, and when the card is orange or red, why and what to check. A doubt names the print it's taken for, the
 * other prints it may be and what tells them apart, so it can be checked on the card itself (the user's wish,
 * 2026-12-03: "Unsure: check the print" on a Plains read as LTR #273 didn't say that LTR #714, its surge foil, has the
 * same art, nor that the card was only too small in the photo to trust the number read).
 */
import { LANGUAGE_LABELS } from '@/lib/cards/languages';
import type { CardMatch } from '../pipeline';
import { codeIn, cornerCovered, MARK, printed, printedCodes } from '../print-check';
import { chosenPrint, doubtTwins, finishesOf, nameDoubt, printDoubt, readFinish, reviewWhy, sameArtPrints, searchLead, type CardStatus, type PrintDoubt } from '../scan-export';
import { needsCheck } from '../scan-queue';
import type { StoredCard } from '../scan-session';

export const STATUS_LABEL: Record<CardStatus, string> = { pending: 'Being checked', sure: 'Sure', review: 'To review', unknown: 'Not recognized', user: 'Corrected by you' };

/** The check on a photo's cards: running now, waiting for its turn, or off (nothing is read). */
export type Checking = 'now' | 'waiting' | 'off';

/** Other prints named in a doubt, at most (then "and N more"). */
const NAMED = 3;

const marksOf = (h: CardMatch) => (h as CardMatch & { marks?: number }).marks ?? 0;
/** A print as the row shows it: "LTR #273". */
const label = (h: CardMatch) => `${h.set.toUpperCase()} #${h.cn}`;
/** "A", "A or B", "A, B or C" (`and` for lists of things to check). */
const list = (items: string[], last = 'or') => (items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} ${last} ${items[items.length - 1]}`);

/** What a print shows that the one the card is taken for doesn't, in a few words ("The List", "promo stamp", "special
 * foil", or its set's name when it prints another set code): what to look for on the card. */
export function setsApart(h: CardMatch, pick: CardMatch): { words: string; look: Look[] } {
  const m = marksOf(h);
  const pm = marksOf(pick);
  const words: string[] = [];
  const look: Look[] = [];
  const newly = (bit: number) => !!(m & bit) && !(pm & bit);
  const lost = (bit: number) => !(m & bit) && !!(pm & bit);
  if (newly(MARK.list)) {
    words.push('The List');
    look.push('list');
  } else if (printed(h)[0] !== printed(pick)[0]) {
    words.push(h.setName);
    look.push('set');
  }
  if (lost(MARK.list)) look.push('list');
  if (newly(MARK.stamp)) words.push('promo stamp');
  if (newly(MARK.date)) words.push('date stamp');
  if (newly(MARK.serial)) words.push('serial number');
  if (newly(MARK.other)) words.push('promo');
  if (newly(MARK.stamp) || newly(MARK.date) || newly(MARK.serial) || newly(MARK.other) || lost(MARK.stamp | MARK.date | MARK.serial)) look.push('stamp');
  const fin = finishesOf(h);
  const pickFin = finishesOf(pick);
  if (newly(MARK.treatment)) {
    words.push('special foil');
    look.push('foil');
  } else if (!fin.includes('nonFoil') && pickFin.includes('nonFoil')) {
    words.push(fin.includes('etched') && !fin.includes('foil') ? 'etched only' : 'foil only');
    look.push('foil');
  } else if (lost(MARK.treatment)) look.push('foil');
  if (!words.length && printed(h)[1] !== printed(pick)[1]) look.push('number');
  return { words: words.length ? words.join(', ') : printed(h)[0] === printed(pick)[0] ? '' : h.setName, look };
}

/** Where on the card a difference shows. */
type Look = 'set' | 'list' | 'stamp' | 'foil' | 'number';
/** What's read at the bottom left, for each difference shown there. */
const BOTTOM_LEFT: Partial<Record<Look, string>> = { set: 'the set code', list: 'The List’s icon', number: 'the number' };

/** What to check on the card, in one phrase: "the set symbol (right of the type line), and the set code and The
 * List’s icon at the bottom left". */
function lookAt(looks: Look[]): string {
  const at = looks.length ? looks : (['set'] as Look[]);
  const bottom = (['set', 'list', 'number'] as Look[]).filter((l) => at.includes(l)).map((l) => BOTTOM_LEFT[l]!);
  const parts = [
    ...(at.includes('set') ? ['the set symbol (right of the type line)'] : []),
    ...(bottom.length ? [`${list(bottom, 'and')} at the bottom left`] : []),
    ...(at.includes('stamp') ? ['any stamp in the art'] : []),
    ...(at.includes('foil') ? ['the foil'] : []),
  ];
  // A part with its own "and" is set off by a comma.
  if (parts.length < 2) return parts[0] ?? '';
  const last = parts[parts.length - 1];
  const sep = parts.some((x) => x.includes(' and ')) ? ', and ' : ' and ';
  return `${parts.slice(0, -1).join(', ')}${sep}${last}`;
}

/** The other prints named, with what sets each apart ("LTR #714 (special foil)"), and what to look at on the card. */
function others(prints: CardMatch[], pick: CardMatch): { names: string; look: string; many: boolean } {
  const parts = prints.map((h) => ({ h, ...setsApart(h, pick) }));
  const named = parts.slice(0, NAMED).map((x) => (x.words ? `${label(x.h)} (${x.words})` : label(x.h)));
  if (parts.length > NAMED) named.push(`${parts.length - NAMED} more`);
  return { names: list(named, 'and'), look: lookAt([...new Set(parts.flatMap((x) => x.look))]), many: parts.length > 1 };
}

/** The same-art prints the card may be besides the one it's taken for: those the check left, else (or `all`: when the
 * reading that narrowed them is itself in doubt, a small card's) every one. */
function otherPrints(c: StoredCard, all = false): CardMatch[] {
  const d = c.check?.print;
  const hits = c.result.more ?? c.result.candidates;
  const pick = d?.pick ?? 0;
  return ((all ? undefined : d?.kept) ?? sameArtPrints(c)).filter((i) => i !== pick && hits[i]).map((i) => hits[i]);
}

/** How the bottom line was read for the print taken: its number (and set code) shown, numbers read that fit none, or
 * nothing read. */
function lineRead(c: StoredCard, pick: CardMatch): 'shown' | 'other' | 'none' {
  const nums = c.check?.print?.read?.numbers ?? [];
  if (!nums.length) return 'none';
  return nums.includes(printed(pick)[1]) ? 'shown' : 'other';
}

/** The numbers read, as the card shows them: the pick's own number when it's among them. */
const numbersRead = (c: StoredCard, pick: CardMatch) => {
  const nums = c.check?.print?.read?.numbers ?? [];
  const own = printed(pick)[1];
  return nums.includes(own) ? own : list(nums.slice(0, 3), 'and');
};

/** What the marks decided, in plain words (print-check.ts byMarks). */
const MARK_WORDS: Record<string, string> = {
  'stamp seen': 'a promo stamp',
  'no stamp': 'no promo stamp',
  'date seen': 'a date stamp',
  'no date': 'no date stamp',
  'serial seen': 'a serial number',
  'no serial': 'no serial number',
  'list seen': 'The List’s icon',
  'no list': 'no List icon',
  '★ read': 'a ★ (foil)',
  '• read': 'a • (non-foil)',
  'shooting star seen': 'the shooting star (foil)',
};
const marksText = (marks: string[] | undefined) => (marks?.length ? `On the card: ${marks.map((m) => MARK_WORDS[m] ?? m).join(', ')}.` : undefined);
const joinDetail = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(' ') || undefined;

const TO_CONFIRM = 'If it’s right, pick it to confirm it: the card then turns blue.';

/** A print doubt in words: the short text for the row (what to do), the reason for the number's tooltip, and the
 * detail (what it's taken for, the other prints and what to check). */
export function doubtWords(c: StoredCard, doubt: PrintDoubt | 'unsure' | 'no pictures'): { text: string; reason: string; detail: string } {
  const pick = chosenPrint(c) as CardMatch | undefined;
  if (!pick) return { text: 'Unsure: check the print', reason: 'its print isn’t sure', detail: '' };
  const twins = doubt === 'twin' || doubt === 'promo' ? doubtTwins(c) : [];
  const alts = twins.length ? twins : otherPrints(c, doubt === 'small');
  const o = others(alts, pick);
  const taken = `${label(pick)} (${pick.setName})`;
  const same = alts.length ? ` ${o.names} ${o.many ? 'have' : 'has'} the same art.` : '';
  const check = `Check ${o.look}.`;
  switch (doubt) {
    case 'small':
      return {
        text: 'Small in the photo: check the number',
        reason: 'the card is small in the photo, so its number may be misread',
        detail: `Its bottom line reads ${numbersRead(c, pick)}, so it’s taken for ${taken}. But the card is small in the photo, and a small number can be misread.${same} Check the number at its bottom left (a closer photo reads it surely). ${TO_CONFIRM}`,
      };
    case 'twin':
    case 'promo': {
      const treatment = twins.length > 0 && twins.every((h) => marksOf(h) & MARK.treatment);
      const list_ = twins.some((h) => marksOf(h) & MARK.list && !(marksOf(pick) & MARK.list));
      const text = treatment ? 'Special foil? Check the foil' : list_ ? 'The List version? Check its icon' : 'Promo version? Check for a stamp';
      const cant = doubt === 'promo' ? (treatment ? 'The scanner can’t tell a special foil (surge, halo…) from a plain one.' : 'The scanner doesn’t know that promo’s stamp (a store or event one).') : 'What tells them apart couldn’t be seen in the photo.';
      return {
        text,
        reason: 'another version shows the same bottom line',
        detail: `Its bottom line reads ${numbersRead(c, pick)}: ${taken}. But ${o.names} ${o.many ? 'show' : 'shows'} the same bottom line and art. ${cant} ${check} If your card is ${twins.length > 1 ? 'one of them' : 'that one'}, pick it.`,
      };
    }
    case 'marks':
      return {
        text: 'Marks don’t match: check the print',
        reason: 'what it shows fits none of its prints',
        detail: `Something seen on the card (a stamp, The List’s icon, or the ★ or •) fits none of its prints with this art, so it was left aside: it’s taken for ${taken}.${same} ${check} ${TO_CONFIRM}`,
      };
    case 'no pictures':
      return {
        text: 'Not compared: check the print',
        reason: 'its prints couldn’t be compared',
        detail: `The pictures of its prints couldn’t be loaded to compare them (no connection?), so it’s taken for the closest match, ${taken}. The Scanner tries again by itself.${same} ${check} ${TO_CONFIRM}`,
      };
    default: {
      // The picture alone chose ('picture', 'unsure'): the bottom line wasn't read, or not clearly.
      const how = lineRead(c, pick);
      const why =
        how === 'none'
          ? 'Its bottom line couldn’t be read (blurred, in shadow, covered or too small)'
          : how === 'other'
            ? `Its bottom line wasn’t read clearly (“${numbersRead(c, pick)}” fits none of the prints found with this art)`
            : `Its bottom line reads ${numbersRead(c, pick)}, but more than one print shows that`;
      const alike = doubt === 'unsure' || (c.check?.print?.margin ?? 0) < 0.05 ? ` and ${o.many ? 'look' : 'looks'} almost the same` : '';
      const but = alts.length ? ` But ${o.names} ${o.many ? 'have' : 'has'} the same art${alike}.` : '';
      const search = how === 'other' ? ' If it’s another print, type its name and number in the picker’s search.' : '';
      return {
        text: how === 'none' ? 'Bottom line unreadable: check the print' : 'Bottom line unclear: check the print',
        reason: how === 'none' ? 'its bottom line couldn’t be read, and its prints look alike' : 'its bottom line didn’t tell its prints apart',
        detail: joinDetail(`${why}, so it was matched by its picture: it looks most like ${taken}.${but}`, marksText(c.check?.print?.marks), `${check}${search} ${TO_CONFIRM}`) ?? '',
      };
    }
  }
}

/** What the bottom line showed of the print taken, its set code and number ("Read on its bottom line: ECL #121."),
 * not the raw text read (flavour text and the artist's name came along). */
function lineWords(c: StoredCard): string | undefined {
  const r = c.check?.print?.read;
  const pick = chosenPrint(c) as CardMatch | undefined;
  if (!r?.numbers.length || !pick) return undefined;
  const text = r.text.replace(/[^A-Z0-9]/g, ' ');
  const code = printedCodes(pick).find((x) => codeIn(x, text));
  const num = printed(pick)[1];
  const shown = [code, r.numbers.includes(num) ? `#${num}` : undefined].filter(Boolean);
  return shown.length ? `Read on its bottom line: ${shown.join(' ')}.` : undefined;
}

/** A print sure by the search's own lead (scan-export.ts searchLead): the other prints with its art look different. */
function looksWords(c: StoredCard): string | undefined {
  const lead = searchLead(c);
  return lead === null ? undefined : `The other prints with this art look clearly different (another frame or border): this one matches the photo far better (${lead.toFixed(2)} ahead).`;
}

/** How the card's print was found, and the text behind it (its tooltip). */
export function printHow(c: StoredCard, checking: Checking): { text: string; color?: string; detail?: string } {
  if (c.edit?.print) return { text: 'Picked by you', color: 'blue' };
  const p = c.check?.print;
  const read = lineWords(c);
  const doubt = printDoubt(c);
  if (doubt) {
    const w = doubtWords(c, doubt);
    return { text: w.text, color: 'orange', detail: w.detail };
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
      case 'year':
        return { text: 'Read on the card: its year', detail: p.read?.year ? `Its bottom line shows ${p.read.year}: of the prints with this art, only this one is from that year.` : undefined };
      case 'read + year':
        return { text: 'Read on the card, with its year', detail: joinDetail(read, p.read?.year ? `Its year (${p.read.year}) tells it from the other prints with that number.` : undefined) };
      case 'marked + checked':
        return { text: 'Its marks, then compared', detail: joinDetail(marksText(p.marks), looksWords(c) ?? (p.margin !== undefined ? `Its picture is clearly the closest (lead ${p.margin.toFixed(2)}).` : undefined)) };
      case 'checked':
      case 'checked: kept':
        return looksWords(c)
          ? { text: 'Clearly this print', detail: joinDetail(marksText(p.marks), looksWords(c)) }
          : { text: 'Compared with the prints', detail: joinDetail(marksText(p.marks), p.margin !== undefined ? `Its picture is clearly the closest (lead ${p.margin.toFixed(2)}).` : undefined) };
      case 'unsure':
      case 'no pictures': {
        // Not decided: to review when other prints share the art (else 'only print' above).
        const w = doubtWords(c, p.how);
        return { text: w.text, color: 'orange', detail: w.detail };
      }
      default:
        return { text: 'Best match', detail: read };
    }
  }
  if (sameArtPrints(c).length < 2) return { text: 'Only print with this artwork' };
  if (!needsCheck(c)) return { text: 'Best match' };
  return checking === 'now'
    ? { text: 'Checking…', color: 'dimmed' }
    : checking === 'waiting'
      ? { text: 'Waiting for its check', color: 'dimmed' }
      : { text: 'Not checked', color: 'orange', detail: `Its print wasn’t checked: ${sameArtPrints(c).length} prints have this art. Check the set symbol and the bottom line, and pick the right one.` };
}

/** Why a card has its colour, for its number's tooltip: what's wrong when it's orange or red. */
export function statusWhy(c: StoredCard, status: CardStatus): string {
  if (status === 'unknown') return 'Not recognized: probably not this card';
  if (status !== 'review') return STATUS_LABEL[status];
  if (nameDoubt(c)) return 'To review: not sure it’s this card';
  if (c.check?.name?.how === 'name line') return 'To review: its name was read on the card, check it';
  if (reviewWhy(c) === 'finish') return 'To review: its finish couldn’t be read';
  const doubt = printDoubt(c);
  const how = c.check?.print?.how;
  const kind = doubt ?? (how === 'unsure' || how === 'no pictures' ? how : null);
  return kind ? `To review: its print isn’t sure (${doubtWords(c, kind).reason})` : 'To review: its print isn’t sure';
}

/** The card's name in doubt: what the photo looks like, the other close cards, and what to do. */
export function nameDoubtDetail(name: string | undefined, doubt: NonNullable<ReturnType<typeof nameDoubt>>): string {
  const also = doubt.others.slice(0, 3).map((h) => h.name);
  const close = also.length ? ` Also close: ${also.join(', ')}.` : '';
  return doubt.level === 'unknown'
    ? `Nothing matches this card well: the closest is ${name ?? '?'}.${close} Pick the right card: type its name in the picker’s search.`
    : `The photo looks most like ${name ?? '?'}, but not clearly.${close} If it’s another card, pick it: the picker shows these too.`;
}

/** What the check read to name the card, and what the picture alone matched. */
export function nameReadDetail(c: StoredCard): string {
  const n = c.check?.name;
  if (!n) return '';
  const name = chosenPrint(c)?.name ?? '?';
  const pictured = (c.result.more ?? c.result.candidates)[0]?.name;
  if (n.how === 'code') return `Its set code and number, read on the card (“${n.read.slice(-60)}”), name it ${name}${pictured ? `; the picture alone looked more like ${pictured}` : ''}.`;
  return `The name on the card reads “${n.read}”, so it’s taken for ${name}${pictured ? `, though its picture looked more like ${pictured}` : ''}. Check the name; if it’s ${pictured ?? 'another card'}, pick it.`;
}

export const langLabel = (lang: string) => LANGUAGE_LABELS[lang] ?? lang.toUpperCase();

/** How the card's finish was found (its marks, print-check.ts finishOf), for its tooltip. */
export function finishHow(c: StoredCard): string | undefined {
  if (c.edit?.finish) return 'Set by you';
  const r = readFinish(c);
  switch (r?.how) {
    case '★ read':
      return '★ read on the card, next to its set code: foil';
    case '• read':
      return '• read on the card, next to its set code: non-foil';
    case 'shooting star seen':
      return 'Shooting star seen at the bottom: foil';
    case 'no shooting star':
      return 'No shooting star at the bottom left of its text box, where its foils have one: non-foil';
    case 'only finish':
      return 'Its print exists only in this finish';
    case 'unread':
      if (cornerCovered(c.check?.marks)) return 'Its bottom-left corner is covered (a finger or another card?), so its ★ (foil) or • (non-foil) can’t be seen. Pick the card’s finish here, even if it’s the one shown: the card then turns blue.';
      return 'Its ★ (foil) or • (non-foil), next to the set code at the bottom left, couldn’t be read. Pick the card’s finish here, even if it’s the one shown: the card then turns blue.';
    case 'default':
      return 'Its frame doesn’t show the finish: set it if the card is foil';
    default:
      return undefined;
  }
}
