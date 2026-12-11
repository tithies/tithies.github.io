/**
 * The export's file targets, made at once in the dialog (nothing is sent to the site): a CSV for the site's own
 * collection import, to import by hand, and a decklist as text in the layout of the site's own exports. Each shows
 * what it would leave behind, and is copied or downloaded.
 */
import { Alert, Button, Group, Select, Stack, Text, Textarea, TextInput } from '@mantine/core';
import { IconCheck, IconCopy, IconDownload, IconInfoCircle } from '@tabler/icons-react';
import { useMemo, useState } from 'react';
import { isEnglish, langLabel } from '@/lib/cards/languages';
import type { SiteProvider } from '@/lib/sites/provider';
import { downloadText } from '@/lib/ui/download';
import { decklist, DECKLIST_FORMATS, LINE_STYLES, SECTION_STYLES, shownFormat, type LineStyle, type SectionStyle } from '../decklist';
import { boardWord, mergeItems, onBoards } from '../plan';
import type { ExportItem } from '../types';
import { DeckBoards } from './DeckBoards';
import type { TargetDraft } from './targets';

const n = (v: number) => v.toLocaleString('en-CA');
const plural = (v: number, one: string, many = `${one}s`) => `${n(v)} ${v === 1 ? one : many}`;
const today = () => new Date().toISOString().slice(0, 10);

/** The file, as it is: read-only, with Copy and Download. */
function FileOutput({ text, fileName, type, rows = 12 }: { text: string; fileName: string; type: string; rows?: number }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      console.error('Export: copying the file', e);
    }
  };
  return (
    <Stack gap="xs">
      <Textarea value={text} readOnly autosize minRows={4} maxRows={rows} styles={{ input: { fontFamily: 'var(--mantine-font-family-monospace)', fontSize: 12 } }} aria-label="The file" />
      <Group gap="xs">
        <Button size="xs" variant="light" leftSection={copied ? <IconCheck size={14} /> : <IconCopy size={14} />} onClick={() => void copy()} disabled={!text}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
        <Button size="xs" variant="light" leftSection={<IconDownload size={14} />} onClick={() => downloadText(fileName, text, type)} disabled={!text}>
          Download {fileName}
        </Button>
      </Group>
    </Stack>
  );
}

/** What a file leaves behind, said once each. */
function Limits({ notes }: { notes: string[] }) {
  if (!notes.length) return null;
  return (
    <Alert color="yellow" variant="light" icon={<IconInfoCircle size={18} />} p="xs">
      <Stack gap={4}>
        {notes.map((t) => (
          <Text key={t} size="sm">
            {t}
          </Text>
        ))}
      </Stack>
    </Alert>
  );
}

/** Copies whose print is in another language than English, and a few of their names. */
function otherLanguages(items: readonly ExportItem[]): { copies: number; names: string } | null {
  const other = items.filter((i) => !isEnglish(i.printLang));
  if (!other.length) return null;
  const names = other.slice(0, 3).map((i) => `${i.name}, ${i.set.toUpperCase()} #${i.cn} in ${langLabel(i.printLang)}`).join('; ');
  return { copies: other.reduce((s, i) => s + i.qty, 0), names: `${names}${other.length > 3 ? '…' : ''}` };
}

/**
 * A CSV for the site's own collection import, to import by hand: Tithies' own export adds the same rows, but it adds
 * a print in another language as itself, one by one; the import takes its English print, the Language column set.
 */
export function CsvFile({ site, items, csvFile }: { site: Pick<SiteProvider, 'label'>; items: readonly ExportItem[]; csvFile: (items: readonly ExportItem[]) => string }) {
  const rows = useMemo(() => mergeItems(items), [items]);
  const text = useMemo(() => (rows.length ? csvFile(rows) : ''), [rows, csvFile]);
  const other = otherLanguages(rows);
  const notes = [
    ...(other
      ? [
          `${plural(other.copies, 'copy', 'copies')} ${other.copies === 1 ? 'is a print' : 'are prints'} in another language than English: ${other.names}. ${site.label}'s CSV import takes ${other.copies === 1 ? 'its' : 'their'} English print, with the Language column set. Exported by Tithies to a binder or the collection, ${other.copies === 1 ? 'it is' : 'they are'} added as ${other.copies === 1 ? 'itself' : 'themselves'}.`,
        ]
      : []),
    `Every copy is Near Mint, not a proxy. Import it in your ${site.label} collection with its own CSV import.`,
  ];
  return (
    <Stack gap="xs">
      <Text size="xs" c="dimmed">
        A file for {site.label}'s own collection import, to import by hand: {plural(rows.reduce((s, i) => s + i.qty, 0), 'copy', 'copies')} in {plural(rows.length, 'line')}. Nothing is sent to {site.label}.
      </Text>
      <Limits notes={notes} />
      <FileOutput text={text} fileName={`tithies-${site.label.toLowerCase()}-${today()}.csv`} type="text/csv;charset=utf-8" />
    </Stack>
  );
}

/**
 * A decklist as text, in the layout of the site's own exports (or its import's headings, or one list): its format,
 * what each line says and how its boards are laid out, its own boards (DeckBoards), and what the layout leaves out.
 */
export function TextDecklist({
  site,
  draft,
  items,
  boardOptions,
  onChange,
}: {
  site: Pick<SiteProvider, 'label' | 'boardLabel' | 'boardOrder'>;
  draft: TargetDraft;
  items: readonly ExportItem[];
  boardOptions: readonly string[];
  onChange: (patch: Partial<TargetDraft>) => void;
}) {
  const o = draft.decklist;
  // Only its own boards (a choice made for a deck target, the maybeboard, isn't one).
  const boards = useMemo(() => Object.fromEntries(Object.entries(draft.boards).filter(([, b]) => boardOptions.includes(b))), [draft.boards, boardOptions]);
  const placed = useMemo(() => onBoards(items, boards), [items, boards]);
  const list = useMemo(() => decklist(placed, { ...o, name: draft.decklistName }), [placed, o, draft.decklistName]);
  const preset = shownFormat(draft.decklistFormat, o);
  const other = o.lines !== 'name' ? otherLanguages(placed) : null;
  const notes = [
    ...list.left.map(({ board, copies }) => `${plural(copies, 'copy', 'copies')} in the ${boardWord(board)} ${copies === 1 ? "isn't" : "aren't"} in this layout (${site.label}'s own exports leave it out): pick "One list" to have every card.`),
    ...(other ? [`A decklist has no language: ${plural(other.copies, 'copy', 'copies')} in another language (${other.names}) ${other.copies === 1 ? 'shows' : 'show'} as ${other.copies === 1 ? 'its' : 'their'} print's set and number, which an import takes as the English print.`] : []),
    ...(o.lines === 'name' ? ['Names only: the prints and finishes aren\'t kept (an import takes each card\'s default print).'] : []),
  ];
  const file = `${(draft.decklistName.trim() || 'decklist').replace(/[^\w -]+/g, '').trim() || 'decklist'}.txt`;
  return (
    <Stack gap="xs">
      <Group grow align="flex-start">
        <Select
          label="Format"
          data={[...DECKLIST_FORMATS.map((f) => ({ value: f.key, label: f.label })), ...(preset ? [] : [{ value: 'custom', label: 'Custom' }])]}
          value={preset ?? 'custom'}
          onChange={(v) => {
            const f = DECKLIST_FORMATS.find((x) => x.key === v);
            if (f) onChange({ decklist: f.options, decklistFormat: f.key });
          }}
          allowDeselect={false}
        />
        <TextInput label="Deck name" description="Optional (Arena's layout shows it)" value={draft.decklistName} onChange={(e) => onChange({ decklistName: e.currentTarget.value })} maxLength={100} />
      </Group>
      <Group grow align="flex-start">
        <Select label="Each line" data={LINE_STYLES} value={o.lines} onChange={(v) => v && onChange({ decklist: { ...o, lines: v as LineStyle }, decklistFormat: null })} allowDeselect={false} />
        <Select label="Boards" data={SECTION_STYLES} value={o.sections} onChange={(v) => v && onChange({ decklist: { ...o, sections: v as SectionStyle }, decklistFormat: null })} allowDeselect={false} />
      </Group>
      <DeckBoards site={site} items={items} boards={boards} onChange={(next) => onChange({ boards: next })} options={boardOptions} />
      <Limits notes={notes} />
      <FileOutput text={list.text} fileName={file} type="text/plain;charset=utf-8" rows={14} />
      <Text size="xs" c="dimmed">
        Nothing is sent to {site.label}: copy it, or download it, and paste or import it where you need it.
      </Text>
    </Stack>
  );
}
