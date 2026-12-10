import { readFileSync } from 'node:fs';
import { bottomCode, boxesWhere, languageOf, linesOf, nearCode, scriptOf, similarity, stageFirst, type OtherReading, type TextState } from '@/features/scanner/language';
import type { CardMatch } from '@/features/scanner/pipeline';
import { checkName, nameByCode, nameByLine, nameFirst, nameFit, nameSure, otherWay } from '@/features/scanner/name-check';
import { afterVisual, againMatters, beforeVisual, bottomSeen, candidates, codeRead, cornerCovered, cornerSeen, MARK, digits, finishOf, keptByYear, marksMatter, ocrAgrees, printed, printedCodes, printedYear, readAgain, readBottom, shows } from '@/features/scanner/print-check';
import type { MarksRead, TextBoxGeo, TextLineRead } from '@/features/scanner/protocol';

// Written by the trainer from real readings: python -m trainer verify fixture --out tests/fixtures/scanner-check.
// Each case is one card read in stages as the page does: the boxes found, the Latin readings of the boxes the
// trainer read (box → text), the other scripts' reading, the printed names and the visual check's result it used,
// and what its rules decided. The extension's rules must read the same boxes and decide the same.
interface Case {
  boxes: TextBoxGeo[];
  first: number[];
  latin: Record<string, { text: string; conf: number; chars?: number[] }>;
  sets: string[];
  name: string | null;
  other: OtherReading | null;
  names: Record<string, string[]> | null;
  lang: string;
  how: string;
  truth: string | null;
  print?: {
    hits: CardMatch[];
    used: number[];
    visual: { winner: number | null; margin: number } | null;
    pick: number;
    how: string;
    /** The marks model's reading (full precision), the prints the read and the marks left, what the marks decided. */
    marks?: MarksRead;
    kept?: number[];
    marks_used?: string[];
    conflict?: boolean;
  };
  /** The finish the marks gave the chosen print. */
  finish?: { finish: string | null; how: string };
  /** The bottom band's second, enlarged read, when the first found no number on it (null: not made). */
  again?: TextLineRead[] | null;
}
const cases = (JSON.parse(readFileSync(`${__dirname}/fixtures/scanner-check/cases.json`, 'utf8')) as { cases: Case[] }).cases;

// Written by the trainer: python -m trainer verify names --index <published index> --split all --out
// tests/fixtures/scanner-check. Each case is one shape of a labelled photo: the search's top 20, its text read in
// stages, the other way up's top 20 (and its text, when the trainer read it), whether it was taken that way, and the
// name read on the card the trainer decided (or none). Every shape whose name isn't sure, and some sure ones.
interface NameCase {
  boxes: TextBoxGeo[];
  first: number[];
  latin: Record<string, { text: string; conf: number; chars?: number[] }>;
  hits: CardMatch[];
  other?: { hits: CardMatch[]; read?: { boxes: TextBoxGeo[]; first: number[]; latin: NameCase['latin'] } };
  flipped?: boolean;
  name: { pick: number; how: string; read: string } | null;
}
const nameCases = (JSON.parse(readFileSync(`${__dirname}/fixtures/scanner-check/names.json`, 'utf8')) as { cases: NameCase[] }).cases;

/** A case's text state with the first stage read, and a reader that reads more from the trainer's readings. */
function staged(c: Pick<Case, 'boxes' | 'latin'>) {
  const state: TextState = { boxes: c.boxes, lines: new Map() };
  const missing: number[] = [];
  const readLatin = async (idx: number[]) => {
    for (const i of idx) {
      if (state.lines.has(i)) continue;
      const l = c.latin[String(i)];
      if (!l) missing.push(i);
      else state.lines.set(i, { ...c.boxes[i], ...l });
    }
  };
  return { state, missing, readLatin };
}

const label = (c: Case) => c.print?.hits[0]?.name ?? c.name ?? '?';
/** The lines the print and the finish read: the first stage's, and the bottom band's second read when the trainer made one. */
const printLines = (c: Case, state: TextState) => [...linesOf(state), ...(c.again ?? [])];

describe('phase 3 rules decide as the trainer does', () => {
  it('has the cases', () => {
    expect(cases.length).toBeGreaterThan(20);
    expect(cases.filter((c) => c.print).length).toBeGreaterThan(5);
  });

  it('reads the same boxes first', () => {
    const diff = cases.filter((c) => JSON.stringify(boxesWhere({ boxes: c.boxes, lines: new Map() }, stageFirst)) !== JSON.stringify(c.first)).map(label);
    expect(diff).toEqual([]);
  });

  it('reads the bottom line again exactly where the trainer did', async () => {
    const withPrint = cases.filter((c) => c.print);
    expect(withPrint.filter((c) => c.again).length).toBeGreaterThan(3);
    const diff: string[] = [];
    for (const c of withPrint) {
      const { state, readLatin } = staged(c);
      await readLatin(c.first);
      if (readAgain(linesOf(state)) !== (c.again != null)) diff.push(`${label(c)}: read again ${readAgain(linesOf(state))}`);
    }
    expect(diff).toEqual([]);
  });

  it('skips the second read only where it changes nothing: the same print and finish without it', async () => {
    const skipped = cases.filter((c) => c.print && c.again && !againMatters(c.print.hits, c.print.marks ?? null, true));
    expect(skipped.length).toBeGreaterThan(0);
    const diff: string[] = [];
    for (const c of skipped) {
      const { state, readLatin } = staged(c);
      await readLatin(c.first);
      const hits = c.print!.hits;
      const marks = c.print!.marks ?? null;
      const decide = (lines: TextLineRead[]) => {
        const b = beforeVisual(hits, lines, marks);
        const d = b.decided ?? afterVisual(b.pool, b.narrowed, c.print!.used, c.print!.visual, b.read, b);
        const cands = candidates(hits);
        const { lineSeen } = cornerSeen(marks, bottomSeen((cands.length ? cands : [0]).map((i) => hits[i]), lines));
        // The finish of every print of the top 20, as the page works it out again when the user picks another.
        return JSON.stringify({ d, finishes: hits.map((h) => finishOf(h, marks, lineSeen)) });
      };
      if (decide(printLines(c, state)) !== decide(linesOf(state))) diff.push(`${label(c)}: decides otherwise without the second read`);
    }
    expect(diff).toEqual([]);
  });

  it('prints', async () => {
    const diff: string[] = [];
    for (const c of cases) {
      if (!c.print) continue;
      const { state, readLatin } = staged(c);
      await readLatin(c.first);
      const b = beforeVisual(c.print.hits, printLines(c, state), c.print.marks ?? null);
      const d = b.decided ?? afterVisual(b.pool, b.narrowed, c.print.used, c.print.visual, b.read, b);
      if (d.pick !== c.print.pick || d.how !== c.print.how) diff.push(`${label(c)}: ${d.pick} (${d.how}) instead of ${c.print.pick} (${c.print.how})`);
      if (c.print.kept?.length && JSON.stringify(d.kept ?? []) !== JSON.stringify(c.print.kept)) diff.push(`${label(c)}: kept ${d.kept} instead of ${c.print.kept}`);
      if (c.print.marks_used && JSON.stringify(d.marks ?? []) !== JSON.stringify(c.print.marks_used)) diff.push(`${label(c)}: marks ${d.marks} instead of ${c.print.marks_used}`);
      if (!!d.conflict !== !!c.print.conflict) diff.push(`${label(c)}: conflict ${!!d.conflict}`);
    }
    expect(diff).toEqual([]);
  });

  it('the marks decide some prints, and the finish as the trainer does', async () => {
    const withMarks = cases.filter((c) => c.print?.marks);
    expect(withMarks.length).toBeGreaterThan(20);
    expect(withMarks.filter((c) => c.print!.how.includes('marked')).length).toBeGreaterThan(3);
    expect(withMarks.filter((c) => c.finish?.how === '★ read').length).toBeGreaterThan(0);
    expect(withMarks.filter((c) => c.finish?.how === 'unread').length).toBeGreaterThan(0);
    const diff: string[] = [];
    for (const c of withMarks) {
      if (!c.finish) continue;
      const { state, readLatin } = staged(c);
      await readLatin(c.first);
      const hits = c.print!.hits;
      const cands = candidates(hits);
      const { lineSeen } = cornerSeen(c.print!.marks, bottomSeen((cands.length ? cands : [0]).map((i) => hits[i]), printLines(c, state)));
      const got = finishOf(hits[c.print!.pick], c.print!.marks, lineSeen);
      if (got.finish !== c.finish.finish || got.how !== c.finish.how) diff.push(`${label(c)}: ${got.finish} (${got.how}) instead of ${c.finish.finish} (${c.finish.how})`);
    }
    expect(diff).toEqual([]);
  });

  it('skips the marks only where they change nothing: the same print and finish without them', async () => {
    const skipped = cases.filter((c) => c.print?.marks && !marksMatter(c.print.hits, nameSure(c.print.hits)));
    expect(skipped.length).toBeGreaterThan(3);
    const diff: string[] = [];
    for (const c of skipped) {
      const { state, readLatin } = staged(c);
      await readLatin(c.first);
      const hits = c.print!.hits;
      const b = beforeVisual(hits, printLines(c, state), null);
      const d = b.decided ?? afterVisual(b.pool, b.narrowed, c.print!.used, c.print!.visual, b.read, b);
      if (d.pick !== c.print!.pick || d.how !== c.print!.how) diff.push(`${label(c)}: ${d.pick} (${d.how}) without the marks, ${c.print!.pick} (${c.print!.how}) with`);
      const cands = candidates(hits);
      const { lineSeen } = bottomSeen((cands.length ? cands : [0]).map((i) => hits[i]), printLines(c, state));
      const f = finishOf(hits[d.pick], null, lineSeen);
      if (c.finish && (f.finish !== c.finish.finish || f.how !== c.finish.how)) diff.push(`${label(c)}: finish ${f.finish} (${f.how}) without the marks, ${c.finish.finish} (${c.finish.how}) with`);
    }
    expect(diff).toEqual([]);
  });

  it('names read on the card, reading only the boxes the trainer read', async () => {
    expect(nameCases.filter((c) => c.name).length).toBeGreaterThan(3);
    expect(nameCases.filter((c) => !c.name).length).toBeGreaterThan(20);
    const diff: string[] = [];
    for (const c of nameCases) {
      const first = staged(c);
      await first.readLatin(c.first);
      // The other way up first (otherWay), read from the trainer's reading that way.
      let read2: ReturnType<typeof staged> | null = null;
      const way = await otherWay(c.hits, first.state, first.readLatin, c.other?.hits, async () => {
        const r = c.other?.read;
        read2 = staged(r ?? { boxes: [], latin: {} });
        if (!r) read2.missing.push(-1);
        else await read2.readLatin(r.first);
        return read2;
      });
      if (!!way !== !!c.flipped) diff.push(`${c.hits[0].name}: ${way ? 'taken' : 'not taken'} the other way up, the trainer ${c.flipped ? 'did' : "didn't"}`);
      const hits = way && c.other ? c.other.hits : c.hits;
      const { state, readLatin } = way ?? first;
      const got = await checkName(hits, state, readLatin);
      const want = c.name ? `${c.name.pick} (${c.name.how}) “${c.name.read}”` : 'none';
      const mine = got ? `${got.pick} (${got.how}) “${got.read}”` : 'none';
      if (mine !== want) diff.push(`${c.hits[0].name}: ${mine} instead of ${want}`);
      for (const [r, latin, what] of [[first, c.latin, ''], [read2, c.other?.read?.latin, ' the other way up']] as const) {
        if (!r) continue;
        if (r.missing.length) diff.push(`${c.hits[0].name}: read boxes ${r.missing.join(', ')}${what} the trainer didn't`);
        if (r.state.lines.size !== Object.keys(latin ?? {}).length) diff.push(`${c.hits[0].name}: read ${r.state.lines.size} boxes${what}, the trainer ${Object.keys(latin ?? {}).length}`);
      }
      if (c.other?.read && !read2) diff.push(`${c.hits[0].name}: not read the other way up, the trainer did`);
    }
    expect(diff).toEqual([]);
  });

  it('languages, reading only the boxes the trainer read', async () => {
    const diff: string[] = [];
    for (const c of cases) {
      const { state, missing, readLatin } = staged(c);
      await readLatin(c.first);
      const got = await languageOf(state, { sets: c.sets, name: c.name, deps: { readLatin, otherScripts: async () => c.other, printedNames: async () => c.names } });
      if (got.lang !== c.lang || got.how !== c.how) diff.push(`${label(c)}: ${got.lang} (${got.how}) instead of ${c.lang} (${c.how})`);
      if (missing.length) diff.push(`${label(c)}: read boxes ${missing.join(', ')} the trainer didn't`);
      if (state.lines.size !== Object.keys(c.latin).length) diff.push(`${label(c)}: read ${state.lines.size} boxes, the trainer ${Object.keys(c.latin).length}`);
    }
    expect(diff).toEqual([]);
  });
});

describe('phase 3 helpers', () => {
  it('reads printed sets and numbers', () => {
    expect(digits('0283')).toBe('283');
    expect(digits('38p')).toBe('38');
    expect(printed({ set: 'plst', cn: 'C13-29' })).toEqual(['C13', '29']);
    expect(printed({ set: 'pbro', cn: '38p' })).toEqual(['BRO', '38']);
    const line = (text: string) => ({ y: 0.95, x: 0.07, h: 0.02, text, conf: 0.9 });
    expect([...readBottom([line('U0040'), line('MULENWOLFSKULLIACK')]).numbers]).toEqual(['40']);
    expect([...readBottom([line('283 R'), line('C21·ENJIM NELSON')]).numbers]).toEqual(['283']);
    expect([...readBottom([line('TM & © 2013 Wizards of the Coast 29/356')]).numbers]).toEqual(['29']);
    // A leading 0 read as Q, O or D: Viscera Seer's 'C 0199 TDC • EN' read as 'C Q199 TDCEN…'.
    expect([...readBottom([line('C Q199 TDCENIOHN STANKO')]).numbers]).toEqual(['199']);
    expect([...readBottom([line('RO216 TDC'), line('LO273 LTR')]).numbers]).toEqual(['216', '273']);
    expect([...readBottom([line('DOMINIK MAYER'), line('TDCQ199'), line('Q1999')]).numbers]).toEqual([]);
  });

  it('reads the bottom line again only when no number was read on it', () => {
    const line = (text: string, y = 0.95) => ({ y, x: 0.07, h: 0.02, text, conf: 0.9 });
    expect(readAgain([line('283 R'), line('C21·ENJIM NELSON')])).toBe(false);
    // Abundant Harvest's tiny line: a set code but no number.
    expect(readAgain([line('u11'), line('STA·JP')])).toBe(true);
    // A year is no number; the rules text's numbers don't count.
    expect(readAgain([line('© 2012 Wizards of the Coast'), line('Draw 2 cards.', 0.7)])).toBe(true);
    expect(readAgain([])).toBe(true);
  });

  it('reads another name only from its set code and number, or a clear name line', () => {
    const h = (name: string, set: string, cn: string, score: number) => ({ scryfallId: `${set}-${cn}`, name, set, setName: set, cn, score }) as CardMatch;
    const line = (text: string) => ({ y: 0.95, x: 0.07, h: 0.02, text, conf: 0.9 });
    const hits = [h('Varragoth, Bloodsky Sire', 'sld', '1809', 0.59), h("Y'shtola, Night's Blessed", 'fic', '207', 0.568), h("Y'shtola, Night's Blessed", 'fic', '215', 0.567)];
    expect(nameSure(hits)).toBe(false);
    expect(nameSure([{ ...hits[0], score: 0.7 }, hits[1]])).toBe(true);
    // A foil Y'shtola in a toploader, the picture taken for Varragoth: 'M 0215' and 'FIC' on the bottom line.
    expect(nameByCode(hits, [line('M 0215'), line('FICEN$JITH/NAKAMURA8')])).toBe(2);
    // The number alone isn't enough; a print of the top name shown keeps it; too far below the top score.
    expect(nameByCode(hits, [line('M 0215')])).toBe(null);
    expect(nameByCode(hits, [line('1809 SLD'), line('0215 FIC')])).toBe(null);
    expect(nameByCode([{ ...hits[0], score: 0.7 }, hits[2]], [line('M 0215 FIC')])).toBe(null);
    expect(nameByLine(hits, "Y'shtola, Night's Blessed")).toBe(1);
    expect(nameByLine(hits, 'Varragoth, Bloodsky Sire')).toBe(null);
    expect(nameByLine(hits, 'Yshtola Nights')).toBe(null);
    expect(nameFirst(['a', 'b', 'c'], 2)).toEqual({ hits: ['c', 'a', 'b'], orig: [2, 0, 1] });
    expect(nameFirst(['a', 'b'], undefined)).toEqual({ hits: ['a', 'b'], orig: [0, 1] });
  });

  it('takes a card the other way up only when its name line reads that way', async () => {
    const h = (name: string, set: string, cn: string, score: number) => ({ scryfallId: `${set}-${cn}`, name, set, setName: set, cn, score }) as CardMatch;
    // Guided Passage under a glare (test-marks): taken upside down, nothing read that way; the right way up, its name.
    const down = [h('Long List of the Ents', 'ltr', '625', 0.575), h('Slimefoot and Squee', 'moc', '450', 0.562), h('Guiding Spirit', 'vis', '131', 0.548)];
    const up = [h("Volrath's Gardens", 'sth', '124', 0.529), h('Reyhan, Last of the Abzan', 'cmr', '534', 0.52), h('Guided Passage', 'plst', 'APC-105', 0.463)];
    const box = { y: 0.05, x: 0.1, h: 0.04 };
    const text = (t: string | null) => {
      const state: TextState = { boxes: [box], lines: new Map(t === null ? [] : [[0, { ...box, text: t, conf: 0.9 }]]) };
      return { state, readLatin: async () => undefined };
    };
    const tried: string[] = [];
    const way = (here: string | null, there: string | null, hits = down, other: CardMatch[] | null = up) => {
      const a = text(here);
      return otherWay(hits, a.state, a.readLatin, other ?? undefined, async () => {
        tried.push(String(there));
        return text(there);
      });
    };
    expect(nameFit(up, 'Guided Passage')).toBe(1);
    expect(nameFit(up, null)).toBe(0);
    expect(await way(null, 'Guided Passage')).not.toBeNull();
    expect(await way('ssaɹɹǝd', 'Guided Passage')).not.toBeNull();
    // Read the other way up, nothing fitting: kept.
    expect(await way(null, 'Iuy;l')).toBeNull();
    expect(tried).toEqual(['Guided Passage', 'Guided Passage', 'Iuy;l']);
    // Its name read this way, a sure name, or no other way kept: not read the other way.
    expect(await way('Long List of the Ents', 'Guided Passage')).toBeNull();
    expect(await way(null, 'Guided Passage', [{ ...down[0], score: 0.7 }, down[1]])).toBeNull();
    expect(await way(null, 'Guided Passage', down, null)).toBeNull();
    expect(tried).toHaveLength(3);
  });

  it('tells scripts and near set codes', () => {
    expect(scriptOf('クリーチャー — 天使')).toBe('kana');
    expect(scriptOf('생물 — 천사')).toBe('hangul');
    expect(scriptOf('Существо — Ангел')).toBe('cyrillic');
    expect(scriptOf('生物 ～天使')).toBe('han');
    expect(nearCode('LTRO', 'LTR')).toBe(true);
    expect(nearCode('MM', 'CMM')).toBe(true);
    expect(nearCode('PTX', 'LTR')).toBe(false);
    const bottom = (text: string) => [{ y: 0.95, x: 0.07, h: 0.02, text, conf: 0.9 }];
    expect(bottomCode(bottom('ERIC DESCHAMPS TM & © 1993-2012 WIZARDS OF THE COAST LLC 24/244'), ['AVR', 'MIC'])).toBe(null);
    expect(bottomCode(bottom('R 0216 TDCENSVETLIN VELINOV'), ['TDC'])).toBe('en');
    expect(bottomCode(bottom('U0315CMMFR'), ['CMM'])).toBe('fr');
    expect(similarity('Cotte de mithril', 'Cotte de mithril')).toBe(1);
    expect(similarity('Mithril Coat', 'Cotte de mithril')).toBeLessThan(0.3);
  });
});

describe('the promos’ PRM code', () => {
  const hit = (set: string, cn: string): CardMatch => ({ scryfallId: `${set}-${cn}`, name: 'Arbor Elf', set, setName: set, cn, lang: 'en', score: 0.8 }) as CardMatch;
  const line = (text: string) => ({ y: 0.95, x: 0.04, h: 0.02, text, conf: 0.9 });

  it('is a code a promo set’s print may show, not a regular print’s nor The List’s', () => {
    expect(printedCodes(hit('pw21', '1'))).toEqual(['W21', 'PRM']);
    expect(printedCodes(hit('pbro', '38p'))).toEqual(['BRO', 'PRM']);
    expect(printedCodes(hit('a25', '160'))).toEqual(['A25']);
    expect(printedCodes(hit('plst', 'A25-160'))).toEqual(['A25']);
  });

  it('tells a PRM promo from a print with the same number, and shows it', () => {
    // A Store Championship promo's bottom line ("001/003 P Store Championship · PRM • EN").
    const bottom = readBottom([line('001/003 P STORE CHAMPIONSHIP'), line('PRM • EN RK POST')]);
    expect(ocrAgrees([hit('a25', '160'), hit('pw21', '1'), hit('m13', '160')], bottom)).toEqual([1]);
    // Another same-art print numbered 1 too: only the code tells them apart.
    expect(ocrAgrees([hit('xyz', '1'), hit('pw21', '1')], bottom)).toEqual([1]);
    expect(shows(hit('pw21', '1'), bottom)).toBe(true);
    expect(shows(hit('xyz', '1'), bottom)).toBe(false);
    expect(codeRead([hit('pw21', '1')], bottom)).toBe(true);
  });
});

describe('the bottom corner seen (marks v2)', () => {
  const marks = (seen?: number): MarksRead => ({ stamp: 0, date: 0, serial: 0, list: 0, shoot: 0, ...(seen === undefined ? {} : { seen }), line: [0.98, 0.01, 0.01] });

  it('takes the ★ or • when v2 sees the corner, whatever the text read; the List icon’s absence still needs a set code read', () => {
    expect(cornerSeen(marks(0.97), { bottomRead: false, lineSeen: false })).toEqual({ bottomRead: false, lineSeen: true });
    expect(cornerSeen(marks(0.2), { bottomRead: true, lineSeen: true })).toEqual({ bottomRead: true, lineSeen: false });
    expect(cornerCovered(marks(0.2))).toBe(true);
  });

  it('leaves it to the text read with v1, which can’t tell a covered corner', () => {
    expect(cornerSeen(marks(), { bottomRead: false, lineSeen: true })).toEqual({ bottomRead: false, lineSeen: true });
    expect(cornerCovered(marks())).toBe(false);
    expect(cornerSeen(null, { bottomRead: true, lineSeen: false })).toEqual({ bottomRead: true, lineSeen: false });
  });
});

describe('the shooting star’s absence (marks v2)', () => {
  // CMM #449 Forest: the 1997 frame (its foils show the shooting star), sold in non-foil and foil.
  const forest = { scryfallId: 'cmm-449', name: 'Forest', set: 'cmm', setName: 'cmm', cn: '449', score: 0.9, finishes: 3, marks: MARK.shoot } as unknown as CardMatch;
  const read = (shoot: number, seen?: number): MarksRead => ({ stamp: 0, date: 0, serial: 0, list: 0, shoot, ...(seen === undefined ? {} : { seen }), line: [0.01, 0.01, 0.98] });

  it('is non-foil when v2 sees the corner and no star', () => {
    expect(finishOf(forest, read(0.01, 0.99), false)).toEqual({ finish: 'nonfoil', how: 'no shooting star' });
    expect(finishOf(forest, read(0.97, 0.99), false)).toEqual({ finish: 'foil', how: 'shooting star seen' });
  });

  it('stays unread when unsure, the corner covered, or with v1 (which missed half the stars)', () => {
    expect(finishOf(forest, read(0.23, 0.98), false).how).toBe('unread');
    expect(finishOf(forest, read(0.01, 0.4), false).how).toBe('unread');
    expect(finishOf(forest, read(0.01), false).how).toBe('unread');
  });
});

describe('a number one digit off', () => {
  const hit = (set: string, cn: string): CardMatch => ({ scryfallId: `${set}-${cn}`, name: 'Geistlight Snare', set, setName: set, cn, lang: 'en', score: 0.8 }) as CardMatch;
  const line = (text: string) => ({ y: 0.95, x: 0.04, h: 0.02, text, conf: 0.9 });

  it('takes the one print whose number is one digit off a whole number read, with its set code', () => {
    // v4's outline: '405' read '403'.
    expect(ocrAgrees([hit('vow', '60'), hit('vow', '405')], readBottom([line('403 P PLAY PROMO VOW*EN')]))).toEqual([1]);
  });

  it('never from a number glued to a letter, maybe cut short', () => {
    // v5's outline (2026-12-08): '405' read '40S'; '40' is one digit off VOW #60.
    const bottom = readBottom([line('40S P PLAY PROMO VOWEN')]);
    expect([...bottom.numbers]).toEqual(['40']);
    expect([...(bottom.cut ?? [])]).toEqual(['40']);
    expect(ocrAgrees([hit('vow', '60'), hit('vow', '405')], bottom)).toEqual([]);
    // A rarity letter split off and a number before '/' are whole.
    expect(readBottom([line('C0241 M3C EN'), line('248/272 R ORI-EN')]).cut).toBeUndefined();
  });
});

describe('the year on the bottom line', () => {
  const line = (text: string, x = 0.2) => ({ y: 0.95, x, h: 0.02, text, conf: 0.9 });
  const hit = (set: string, cn: string, year: number, score = 0.9): CardMatch =>
    ({ scryfallId: `${set}-${cn}`, name: 'Fog', set, setName: set, cn, lang: 'en', art: 7, score, year }) as CardMatch;

  it('reads the year a card prints, the last of a range, anywhere on the bottom band', () => {
    expect(printedYear([line('TM & © 1993-2012 Wizards of the Coast LLC 172/249')], 2026)).toBe(2012);
    expect(printedYear([line('2012Wands of dhe Ch L1C 13224')], 2026)).toBe(2012);
    expect(printedYear([line('™ & © 2O24 Wizards of the Coast', 0.6)], 2026)).toBe(2024);
    // 1993 alone is a range's start with its end misread; the text box above the band doesn't count; nor the future.
    expect(printedYear([line('1993-2O1')], 2026)).toBe(undefined);
    expect(printedYear([{ ...line('2012'), y: 0.8 }], 2026)).toBe(undefined);
    expect(printedYear([line('2031')], 2026)).toBe(undefined);
    expect(readBottom([line('© 2016 Wizards', 0.6)]).year).toBe(2016);
    // Each digit read surely: Rampaging Brontodon's 2023 read as 2021 with its last digit at 0.497.
    const conf = (text: string, digits: number[]) => {
      const at = text.search(/\d{4}/);
      return { ...line(text, 0.6), chars: [...text].map((_, i) => (i >= at && i < at + 4 ? digits[i - at] : 0.99)) };
    };
    expect(printedYear([conf('&  2021 Wizards', [0.963, 0.994, 0.984, 0.497])], 2026)).toBe(undefined);
    expect(printedYear([conf('&  2023 Wizards', [0.963, 0.994, 0.984, 0.91])], 2026)).toBe(2023);
    // Without the characters' confidences (they didn't match the text one for one), the year counts.
    expect(printedYear([line('&  2021 Wizards', 0.6)], 2026)).toBe(2021);
  });

  it('keeps the prints with the year read, and those whose year is unknown', () => {
    const fog = [hit('m13', '172', 2012), hit('m14', '171', 2013), hit('m12', '173', 2011), hit('ema', '167', 2016), hit('plst', 'EMA-167', 2016)];
    expect(keptByYear([0, 1, 2, 3, 4], fog, 2012)).toEqual([0]);
    expect(keptByYear([0, 1, 2, 3, 4], fog, 2016)).toEqual([3, 4]);
    // No print shows it, or all do: nothing ruled out.
    expect(keptByYear([0, 1, 2], fog, 2020)).toBe(null);
    expect(keptByYear([3, 4], fog, 2016)).toBe(null);
    expect(keptByYear([0, 1], [hit('m13', '172', 2012), hit('xyz', '1', 0)], 2012)).toBe(null);
    expect(keptByYear([0, 1, 2], [hit('m13', '172', 2012), hit('xyz', '1', 0), hit('m14', '171', 2013)], 2012)).toEqual([0, 1]);
  });

  it('decides the print by its year, after the number', () => {
    const fog = [hit('m14', '171', 2013, 0.946), hit('m13', '172', 2012, 0.945), hit('m12', '173', 2011, 0.94)];
    // Fog's number misread, its year read: M13.
    const b = beforeVisual(fog, [line('2012Wands of dhe Ch L1C 13224')]);
    expect(b.decided).toEqual({ pick: 1, how: 'year', read: { numbers: [], text: '2012WANDS OF DHE CH L1C 13224', year: 2012 } });
    // Suffer the Past: the same number in C21 and M3C; "© 2024" tells them apart.
    const stp = [hit('c21', '155', 2021), hit('m3c', '155', 2024)];
    expect(beforeVisual(stp, [line('155/320'), line('© 2024 Wizards of the Coast', 0.6)]).decided?.how).toBe('read + year');
    expect(beforeVisual(stp, [line('155/320'), line('© 2024 Wizards of the Coast', 0.6)]).decided?.pick).toBe(1);
    // Older stored hits without years: nothing changes.
    const old = fog.map((h) => {
      const { year: _y, ...rest } = h as CardMatch & { year?: number };
      return rest as CardMatch;
    });
    expect(beforeVisual(old, [line('2012Wands of dhe Ch')]).decided).toBe(undefined);
  });
});
