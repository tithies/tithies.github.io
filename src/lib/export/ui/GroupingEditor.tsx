import { ActionIcon, Box, Button, Checkbox, CloseButton, Group, ScrollArea, Select, Stack, Text, TextInput, Tooltip } from '@mantine/core';
import { IconChevronDown, IconChevronRight, IconFolder, IconPencil } from '@tabler/icons-react';
import { useMemo, useRef, useState } from 'react';
import {
  clearFineTuning,
  deckName,
  deckSlot,
  GROUP_KEY_LABELS,
  GROUP_KEYS,
  groupTree,
  leaves,
  MAX_NAME_FORMAT,
  NAME_IDENTIFIERS,
  nameFormatAt,
  parentPath,
  setFolderNames,
  setFolders,
  setLevel,
  setNameAt,
  setSplit,
  type GroupNode,
} from '../grouping';
import type { ExportItem, GroupKey, Grouping, SplitChoice } from '../types';

const n = (v: number) => v.toLocaleString('en-CA');
const plural = (v: number, one: string, many = `${one}s`) => `${n(v)} ${v === 1 ? one : many}`;
const NONE = 'none';
const AUTO = 'auto';
const splitLabel = (k: GroupKey) => `Split by ${GROUP_KEY_LABELS[k].toLowerCase()}`;

/** A name format, with a button per identifier (added where the cursor is). */
function NameFormatInput(p: { value: string; onChange: (v: string) => void; placeholder: string; label?: string; description?: string; ariaLabel?: string; clearable?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const insert = (id: string) => {
    const el = ref.current;
    const start = el?.selectionStart ?? p.value.length;
    const end = el?.selectionEnd ?? start;
    p.onChange((p.value.slice(0, start) + id + p.value.slice(end)).slice(0, MAX_NAME_FORMAT));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + id.length, start + id.length);
    });
  };
  return (
    <Stack gap={4}>
      <TextInput
        ref={ref}
        size="xs"
        label={p.label}
        description={p.description}
        aria-label={p.ariaLabel}
        value={p.value}
        placeholder={p.placeholder}
        maxLength={MAX_NAME_FORMAT}
        onChange={(e) => p.onChange(e.currentTarget.value)}
        rightSection={p.clearable && p.value ? <CloseButton size="xs" onClick={() => p.onChange('')} aria-label="Back to the name of the group it is in" /> : null}
      />
      <Group gap={4}>
        {NAME_IDENTIFIERS.map((x) => (
          <Tooltip key={x.id} label={`Adds ${x.id}: “${x.example}”`}>
            <Button size="compact-xs" variant="light" color="gray" onClick={() => insert(x.id)}>
              {x.label}
            </Button>
          </Tooltip>
        ))}
      </Group>
    </Stack>
  );
}

/** A deck of the folder: its name, cards (every group of that name), and how many groups have that name. */
interface DeckInfo {
  name: string;
  copies: number;
  groups: number;
}

export interface GroupingEditorProps {
  /** The cards, each with its group (set, rarity, color identity). */
  items: ExportItem[];
  grouping: Grouping;
  onChange: (g: Grouping) => void;
  /** The folder's name (a deck when nothing is split is named after it). */
  folderName: string;
  /** Most cards a deck holds. */
  maxCards: number;
  /** Cards in the folder's decks already there, by lowercased name (an existing folder: same-name decks get the cards). */
  existing: ReadonlyMap<string, number>;
}

interface RowProps extends Omit<GroupingEditorProps, 'items'> {
  node: GroupNode;
  depth: number;
  /** Each deck by where it goes (its folder and name), and where each group's deck goes (by path). */
  decks: ReadonlyMap<string, DeckInfo>;
  deckOf: ReadonlyMap<string, string>;
  /** How many groups each folder is made of (by where it is and its name). */
  folderGroups: ReadonlyMap<string, number>;
}

function NodeRow(p: RowProps) {
  const { node, depth, grouping } = p;
  const [open, setOpen] = useState(depth === 0);
  const [editing, setEditing] = useState(false);
  const own = node.path ? grouping.names[node.path] : undefined;
  const naming = !!node.path && (editing || own !== undefined);
  const free = GROUP_KEYS.filter((k) => !node.used.includes(k));
  const leaf = !node.split;
  const key = leaf ? p.deckOf.get(node.path) : undefined;
  const deck = key ? p.decks.get(key) : undefined;
  const there = key ? (p.existing.get(key) ?? null) : null;
  const size = (deck?.copies ?? node.copies) + (there ?? 0);
  const tooBig = !!deck && size > p.maxCards;
  const badName = !!deck && (deck.name.trim().length < 2 || deck.name.trim().length > 100);
  const level = node.used.length + 1;
  const options = [
    { value: AUTO, label: `As level ${level}: ${node.auto ? `by ${GROUP_KEY_LABELS[node.auto].toLowerCase()}` : "don't split"}` },
    ...(node.auto ? [{ value: NONE, label: "Don't split: one deck" }] : []),
    ...free.filter((k) => k !== node.auto).map((k) => ({ value: k, label: splitLabel(k) })),
  ];
  const pad = depth * 18;
  return (
    <>
      <Group gap={6} wrap="nowrap" pl={pad} py={2}>
        {node.split ? (
          <ActionIcon size="sm" variant="subtle" color="gray" onClick={() => setOpen((o) => !o)} aria-label={open ? `Fold ${node.label}` : `Unfold ${node.label}`}>
            {open ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
          </ActionIcon>
        ) : (
          <Box w={22} />
        )}
        {node.folder && <IconFolder size={14} style={{ flexShrink: 0 }} aria-label="Folder" />}
        <Text size="sm" fw={depth === 0 ? 600 : undefined} style={{ flex: 1, minWidth: 0 }} truncate>
          {node.label}
        </Text>
        <Text size="xs" c={tooBig ? 'red' : 'dimmed'} className="ti-num" style={{ whiteSpace: 'nowrap' }}>
          {plural(node.copies, 'card')}
        </Text>
        {free.length > 0 ? (
          <Select
            size="xs"
            w={224}
            data={options}
            value={node.overridden ? (node.split ?? NONE) : AUTO}
            onChange={(v) => {
              const choice = !v || v === AUTO ? AUTO : (v as SplitChoice);
              if (choice !== AUTO && choice !== NONE) setOpen(true);
              p.onChange(setSplit(grouping, node.path, choice));
            }}
            allowDeselect={false}
            aria-label={`How to split ${node.label}`}
            styles={node.overridden ? { input: { borderColor: 'var(--mantine-primary-color-filled)', fontWeight: 600 } } : undefined}
          />
        ) : (
          <Box w={224} />
        )}
        {node.path ? (
          <Tooltip label={leaf ? 'Name this deck another way' : `Name the decks of ${node.label} another way`}>
            <ActionIcon
              size="sm"
              variant={own !== undefined ? 'light' : 'subtle'}
              color={own !== undefined ? undefined : 'gray'}
              onClick={() => setEditing((e) => !e)}
              aria-label={leaf ? `Name the deck of ${node.label}` : `Name the decks of ${node.label}`}
              aria-pressed={naming}
            >
              <IconPencil size={14} />
            </ActionIcon>
          </Tooltip>
        ) : (
          <Box w={28} />
        )}
      </Group>
      {naming && (
        <Box pl={pad + 28} pr={34} pb={4}>
          <NameFormatInput
            value={own ?? ''}
            onChange={(v) => p.onChange(setNameAt(grouping, node.path, v))}
            placeholder={nameFormatAt(grouping, parentPath(node.path))}
            ariaLabel={leaf ? `Name of the deck of ${node.label}` : `Names of the decks of ${node.label}`}
            clearable
          />
        </Box>
      )}
      {node.folder && (
        <Text size="xs" c="dimmed" pl={pad + 28} pb={2}>
          Folder “{node.folder}”, its decks inside
          {(p.folderGroups.get(deckSlot(node.folders, node.folder)) ?? 1) > 1
            ? ` · one folder with ${plural((p.folderGroups.get(deckSlot(node.folders, node.folder)) ?? 1) - 1, 'other group')} of the same name`
            : ''}
        </Text>
      )}
      {leaf && deck && (
        <Text size="xs" c={tooBig || badName ? 'red' : 'dimmed'} pl={pad + 28} pb={2}>
          Deck “{deck.name}”
          {deck.groups > 1 ? ` · one deck with ${plural(deck.groups - 1, 'other group')} of the same name (${plural(deck.copies, 'card')})` : ''}
          {there != null ? ` · the deck already in the folder gets them (${plural(there, 'card')} now)` : ''}
          {tooBig ? ` · ${n(size)} cards: a deck holds at most ${n(p.maxCards)}` : ''}
          {badName ? ` · a deck name has 2 to 100 characters (this one ${deck.name.trim().length})` : ''}
        </Text>
      )}
      {node.split && open && node.children.map((c) => <NodeRow key={c.path} {...p} node={c} depth={depth + 1} />)}
    </>
  );
}

/**
 * How a deck folder export splits the cards into decks and names them: what each level splits by,
 * the decks' name format, then a tree of the real groups where each can be split or named its own way.
 */
export function GroupingEditor(props: GroupingEditorProps) {
  const { items, grouping, onChange, folderName, maxCards, existing } = props;
  const { tree, decks, deckOf, folderGroups, tuned } = useMemo(() => {
    const tree = groupTree(items, grouping, folderName);
    const decks = new Map<string, DeckInfo>();
    const deckOf = new Map<string, string>();
    for (const leaf of leaves(tree)) {
      if (!leaf.items.length) continue;
      const name = deckName(leaf, folderName, grouping);
      const key = deckSlot(leaf.folders, name);
      deckOf.set(leaf.path, key);
      const d = decks.get(key);
      if (d) {
        d.copies += leaf.copies;
        d.groups += 1;
      } else decks.set(key, { name, copies: leaf.copies, groups: 1 });
    }
    // The groups split or named another way, as the tree has them; the groups of each folder.
    let tuned = 0;
    const folderGroups = new Map<string, number>();
    const walk = (x: GroupNode) => {
      if (x.overridden || (x.path && grouping.names[x.path] !== undefined)) tuned++;
      if (x.folder) folderGroups.set(deckSlot(x.folders, x.folder), (folderGroups.get(deckSlot(x.folders, x.folder)) ?? 0) + 1);
      x.children.forEach(walk);
    };
    walk(tree);
    return { tree, decks, deckOf, folderGroups, tuned };
  }, [items, grouping, folderName]);
  const sizes = [...decks.entries()].map(([k, d]) => d.copies + (existing.get(k) ?? 0));
  const largest = sizes.length ? Math.max(...sizes) : 0;
  const over = sizes.filter((s) => s > maxCards).length;
  const levels = grouping.levels;
  const shown = Math.min(levels.length + 1, GROUP_KEYS.length);
  // Only a level with a level after it makes folders.
  const folderLevels = levels.slice(0, -1).flatMap((_, i) => (grouping.folders[i] ? [i] : []));
  return (
    <Stack gap={6}>
      <Text size="sm" fw={500}>
        Decks in the folder
      </Text>
      <Text size="xs" c="dimmed">
        Level 1 splits every card by set, rarity or color identity, level 2 splits each of those groups, level 3 each of theirs. A group that isn't split
        is one deck. A level can also make each of its groups a folder, with the decks it is split into inside. Sets include their own sets (FIC goes
        with FIN, “Final Fantasy”); two colors or more are “MultiColor”.
      </Text>
      <Group gap="xs" align="flex-start">
        {Array.from({ length: shown }, (_, i) => {
          const earlier = levels.slice(0, i);
          return (
            <Stack key={i} gap={6}>
              <Select
                size="xs"
                w={180}
                label={`Level ${i + 1}`}
                data={[{ value: NONE, label: i === 0 ? "Don't split: one deck" : "Don't split" }, ...GROUP_KEYS.filter((k) => !earlier.includes(k)).map((k) => ({ value: k, label: splitLabel(k) }))]}
                value={levels[i] ?? NONE}
                onChange={(v) => onChange(setLevel(grouping, i, !v || v === NONE ? null : (v as GroupKey)))}
                allowDeselect={false}
              />
              {i < levels.length - 1 && (
                <Checkbox
                  size="xs"
                  label="A folder for each"
                  checked={grouping.folders[i] === true}
                  onChange={(e) => onChange(setFolders(grouping, i, e.currentTarget.checked))}
                  aria-label={`A folder for each group of level ${i + 1}`}
                />
              )}
            </Stack>
          );
        })}
      </Group>
      {folderLevels.map((i, k) => (
        <NameFormatInput
          key={i}
          label={`Folder names, level ${i + 1}`}
          description={
            k === 0
              ? 'Like deck names, with letters, numbers, spaces and hyphens only (other signs are left out). The decks and folders inside are named from the groups after their folder.'
              : undefined
          }
          value={grouping.folderNames[i] ?? ''}
          onChange={(format) => onChange(setFolderNames(grouping, i, format))}
          placeholder="{groups}"
        />
      ))}
      <NameFormatInput
        label="Deck names"
        description="The buttons add a deck's set, rarity… to its name; one the deck isn't split by is left out. Decks with the same name are one deck."
        value={grouping.name}
        onChange={(name) => onChange({ ...grouping, name })}
        placeholder="{groups}"
      />
      <Group justify="space-between" gap="xs" mt={4}>
        <Text size="sm" fw={500}>
          Each group
        </Text>
        {tuned > 0 && (
          <Button size="compact-xs" variant="subtle" onClick={() => onChange(clearFineTuning(grouping))}>
            Undo the {plural(tuned, 'change')} below
          </Button>
        )}
      </Group>
      <Text size="xs" c="dimmed">
        Split a group another way than its level, or name its decks another way (the pencil).
      </Text>
      {/* The scrollbar takes its own room: it doesn't cover the pencils. */}
      <ScrollArea.Autosize mah={380} type="auto" offsetScrollbars="present">
        <NodeRow
          grouping={grouping}
          onChange={onChange}
          folderName={folderName}
          maxCards={maxCards}
          existing={existing}
          node={tree}
          depth={0}
          decks={decks}
          deckOf={deckOf}
          folderGroups={folderGroups}
        />
      </ScrollArea.Autosize>
      <Text size="xs" c={over ? 'red' : 'dimmed'} className="ti-num">
        {plural(decks.size, 'deck')} · the largest has {plural(largest, 'card')}
        {over ? ` · ${plural(over, 'deck')} over ${n(maxCards)} cards: split ${over === 1 ? 'it' : 'them'} further` : ''}
      </Text>
    </Stack>
  );
}
