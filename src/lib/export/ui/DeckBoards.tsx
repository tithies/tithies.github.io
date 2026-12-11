import { Alert, Button, Checkbox, Group, NativeSelect, Paper, ScrollArea, Stack, Table, Text, TextInput } from '@mantine/core';
import { IconAlertTriangle, IconSearch } from '@tabler/icons-react';
import { useMemo, useState } from 'react';
import { copyKey } from '@/lib/cards/prints';
import { FinishText } from '@/lib/ui/Foil';
import type { SiteProvider } from '@/lib/sites/provider';
import { JobProgress } from '@/lib/ui/JobProgress';
import { boardWord, MAINBOARD, mergeItems } from '../plan';
import type { ExportItem } from '../types';

/** Rows shown before "Show all". */
const FIRST = 150;

const n = (v: number) => v.toLocaleString('en-CA');
const plural = (v: number, one: string, many = `${one}s`) => `${n(v)} ${v === 1 ? one : many}`;

/** A card's row key in the chooser: its print, finish and language (the export's lines). */
export const boardRowKey = (i: Pick<ExportItem, 'set' | 'cn' | 'finish' | 'lang'>) => copyKey(i.set, i.cn, i.finish, i.lang);

/** The cards with the board each was given (`boards`, by boardRowKey); the mainboard needs none. */
export function withBoards(items: readonly ExportItem[], boards: Readonly<Record<string, string>>): ExportItem[] {
  if (!Object.keys(boards).length) return items as ExportItem[];
  return items.map((i) => {
    const b = boards[boardRowKey(i)];
    return b && b !== MAINBOARD ? { ...i, board: b } : i;
  });
}

export interface DeckBoardsProps {
  site: Pick<SiteProvider, 'label' | 'boardLabel' | 'boardOrder'>;
  /** The export's cards (one row per print, finish and language). */
  items: readonly ExportItem[];
  /** The board of each row that isn't in the mainboard (boardRowKey → board). */
  boards: Readonly<Record<string, string>>;
  onChange: (boards: Record<string, string>) => void;
  /** The boards a card can go in (the mainboard among them). */
  options: readonly string[];
  /** Several deck targets: the same boards for each. */
  several: boolean;
  /** The site's cards for the cards in another board being found (before the preview), and a failure to. */
  finding: { done: number; total: number } | null;
  findError: string | null;
}

/**
 * Which deck board each card goes in (deck and deck folder targets): every card in the mainboard unless given another.
 * Closed, it says how many copies go in each board; open, it lists the cards, to give one or several of them (ticked,
 * found by name or set) another board at once.
 */
export function DeckBoards({ site, items, boards, onChange, options, several, finding, findError }: DeckBoardsProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [all, setAll] = useState(false);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const rows = useMemo(() => mergeItems(items), [items]);
  const sorted = useMemo(() => [...options].sort((a, b) => site.boardOrder(a) - site.boardOrder(b)), [options, site]);
  const boardOf = (key: string) => boards[key] ?? MAINBOARD;
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(boardOf(r.key), (counts.get(boardOf(r.key)) ?? 0) + r.qty);
  const summary =
    counts.size <= 1 && (counts.has(MAINBOARD) || !counts.size)
      ? 'Every card goes in the mainboard.'
      : `${sorted
          .filter((b) => counts.get(b))
          .map((b, k) => `${k ? n(counts.get(b)!) : plural(counts.get(b)!, 'copy', 'copies')} in the ${boardWord(b)}`)
          .join(', ')}.`;
  const q = query.trim().toLowerCase();
  const found = q ? rows.filter((r) => r.name.toLowerCase().includes(q) || r.set.toLowerCase() === q || `${r.set} ${r.cn}`.toLowerCase().includes(q)) : rows;
  const shown = all ? found : found.slice(0, FIRST);
  const tickedFound = found.filter((r) => ticked.has(r.key)).length;
  /** Gives these rows that board (the mainboard: no entry). */
  const put = (keys: readonly string[], board: string) => {
    const next = { ...boards };
    for (const k of keys) {
      if (board === MAINBOARD) delete next[k];
      else next[k] = board;
    }
    onChange(next);
  };
  const tick = (keys: readonly string[], on: boolean) => {
    const next = new Set(ticked);
    for (const k of keys) {
      if (on) next.add(k);
      else next.delete(k);
    }
    setTicked(next);
  };
  const selected = [...ticked].filter((k) => rows.some((r) => r.key === k));

  return (
    <Paper withBorder p="sm" radius="md">
      <Stack gap="xs">
        <Group justify="space-between" wrap="nowrap" align="flex-start">
          <Stack gap={0}>
            <Text fw={600} size="sm">
              Deck boards
            </Text>
            <Text size="xs" c="dimmed">
              {summary}
              {several ? ' The same for every deck target.' : ''}
            </Text>
          </Stack>
          <Button size="xs" variant="light" onClick={() => setOpen((o) => !o)}>
            {open ? 'Done' : 'Choose the boards'}
          </Button>
        </Group>
        {finding && (
          <Stack gap={4}>
            <Text size="sm">Finding each card for another board on {site.label}… (reads only)</Text>
            <JobProgress size="lg" done={finding.done} total={finding.total} note={`${n(finding.done)} of ${plural(finding.total, 'card')}`} />
          </Stack>
        )}
        {findError && (
          <Alert color="red" variant="light" icon={<IconAlertTriangle size={18} />} p="xs">
            {findError}
          </Alert>
        )}
        {open && (
          <>
            <Text size="xs" c="dimmed">
              Tick cards, then pick their board; or change one card's board in its row. A card in another board than the mainboard is added on its own, one at a time,
              so the export takes a little longer. A new deck that gets cards in Commanders is made a commander deck; an existing deck must be one.
            </Text>
            <Group gap="xs" align="flex-end">
              <TextInput
                size="xs"
                w={220}
                placeholder="Find a card: name or set"
                leftSection={<IconSearch size={14} />}
                value={query}
                onChange={(e) => setQuery(e.currentTarget.value)}
              />
              <Text size="xs" c="dimmed">
                {selected.length ? `${plural(selected.length, 'card')} ticked: put in` : 'Tick cards to move several at once'}
              </Text>
              {sorted.map((b) => (
                <Button
                  key={b}
                  size="compact-xs"
                  variant="default"
                  disabled={!selected.length}
                  onClick={() => {
                    put(selected, b);
                    setTicked(new Set());
                  }}
                >
                  {site.boardLabel(b)}
                </Button>
              ))}
              <Button size="compact-xs" variant="subtle" disabled={!Object.keys(boards).length} onClick={() => onChange({})}>
                All back in the mainboard
              </Button>
            </Group>
            <ScrollArea.Autosize mah={320} type="auto" offsetScrollbars>
              <Table fz="xs" verticalSpacing={2} striped highlightOnHover>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th w={30}>
                      <Checkbox
                        size="xs"
                        aria-label="Tick every card listed"
                        checked={found.length > 0 && tickedFound === found.length}
                        indeterminate={tickedFound > 0 && tickedFound < found.length}
                        onChange={(e) => tick(found.map((r) => r.key), e.currentTarget.checked)}
                      />
                    </Table.Th>
                    <Table.Th>Card</Table.Th>
                    <Table.Th>Print</Table.Th>
                    <Table.Th ta="right">Copies</Table.Th>
                    <Table.Th>Board</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {shown.map((r) => (
                    <Table.Tr key={r.key}>
                      <Table.Td>
                        <Checkbox size="xs" aria-label={`Tick ${r.name}`} checked={ticked.has(r.key)} onChange={(e) => tick([r.key], e.currentTarget.checked)} />
                      </Table.Td>
                      <Table.Td>{r.name}</Table.Td>
                      <Table.Td>
                        {r.set.toUpperCase()} #{r.cn} · <FinishText finish={r.finish} />
                      </Table.Td>
                      <Table.Td ta="right" className="ti-num">
                        {r.qty}
                      </Table.Td>
                      <Table.Td>
                        <NativeSelect
                          size="xs"
                          w={130}
                          aria-label={`Board of ${r.name}`}
                          data={sorted.map((b) => ({ value: b, label: site.boardLabel(b) }))}
                          value={boardOf(r.key)}
                          onChange={(e) => put([r.key], e.currentTarget.value)}
                        />
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
              {!found.length && (
                <Text size="xs" c="dimmed" p="xs">
                  No card matches.
                </Text>
              )}
            </ScrollArea.Autosize>
            {!all && found.length > FIRST && (
              <Button size="xs" variant="subtle" onClick={() => setAll(true)} style={{ alignSelf: 'flex-start' }}>
                Show all {n(found.length)}
              </Button>
            )}
          </>
        )}
      </Stack>
    </Paper>
  );
}