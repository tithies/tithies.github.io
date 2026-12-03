import { Select, Stack, Text, type ComboboxItem, type OptionsFilter } from '@mantine/core';
import { useMemo } from 'react';
import { findPrints, printSearch, type PrintSearch } from '../print-search';
import type { PrintInfo } from '../reference';

const keyOf = (p: Pick<PrintInfo, 'scryfallId' | 'back'>) => `${p.scryfallId}${p.back ? '~back' : ''}`;
const extra = (p: PrintInfo) => `${p.lang && p.lang !== 'en' ? ` · ${p.lang.toUpperCase()}` : ''}${p.back ? ' · back' : ''}`;

/**
 * Search prints (back faces too): every print of the index, or only your owned prints of it. Words of the name, set
 * code, set name or number, in any order (print-search.ts). `onHover`: the print of the option under the pointer
 * (null when the pointer leaves it, or the list closes), for a preview.
 */
export function PrintPicker({
  prints,
  onPick,
  onHover,
  placeholder = 'Another of your prints…',
  nothingFound = 'Not in your collection',
  w = 260,
}: {
  prints: readonly PrintInfo[];
  onPick: (p: PrintInfo) => void;
  onHover?: (p: PrintInfo | null) => void;
  placeholder?: string;
  nothingFound?: string;
  w?: number;
}) {
  const { data, byKey, filter } = useMemo(() => {
    const byKey = new Map<string, PrintInfo>();
    for (const p of prints) byKey.set(keyOf(p), p);
    const texts = new Map<string, PrintSearch>();
    const data = [...byKey.values()]
      .sort((a, b) => a.name.localeCompare(b.name) || a.set.localeCompare(b.set) || a.cn.localeCompare(b.cn, undefined, { numeric: true }))
      .map((p) => {
        const value = keyOf(p);
        texts.set(value, printSearch(p));
        return { value, label: `${p.name} · ${p.set.toUpperCase()} #${p.cn} · ${p.setName}${extra(p)}` };
      });
    const filter: OptionsFilter = ({ options, search, limit }) =>
      findPrints(
        options.filter((o): o is ComboboxItem => 'value' in o),
        (o) => texts.get(String(o.value)),
        search,
        limit,
      );
    return { data, byKey, filter };
  }, [prints]);
  return (
    <Select
      size="xs"
      w={w}
      placeholder={placeholder}
      searchable
      clearable={false}
      limit={40}
      data={data}
      filter={filter}
      value={null}
      nothingFoundMessage={nothingFound}
      renderOption={({ option }) => {
        const p = byKey.get(option.value);
        if (!p) return option.label;
        return (
          <Stack gap={0} onMouseEnter={() => onHover?.(p)} onMouseLeave={() => onHover?.(null)}>
            <Text size="xs">{p.name}</Text>
            <Text size="xs" c="dimmed">
              {p.set.toUpperCase()} #{p.cn} · {p.setName}
              {extra(p)}
            </Text>
          </Stack>
        );
      }}
      onChange={(v) => {
        const p = v ? byKey.get(v) : undefined;
        if (p) onPick(p);
      }}
      onDropdownClose={() => onHover?.(null)}
      comboboxProps={{ withinPortal: true }}
    />
  );
}
