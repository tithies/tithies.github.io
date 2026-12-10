import { Combobox, InputBase, Select, type ComboboxItem, type SelectProps } from '@mantine/core';
import { useEffect, useRef, useState } from 'react';

/**
 * A Select drawn as a plain field (the same input, value and arrow) until it's used: a photo's table has two per card,
 * and making a photo's Selects (their options, their lists' positioning) took most of a photo change (measured
 * 2026-12-10). Pressed, the real Select takes its place opened; reached with the keyboard, focused (a searchable one
 * opens on focus, as it does). Read-only or disabled, it stays the plain field.
 */
export function LazySelect(props: Omit<SelectProps, 'data'> & { data: ComboboxItem[] }) {
  const [real, setReal] = useState<'press' | 'focus' | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const input = ref.current;
    if (!real || !input) return;
    input.focus();
    // Opened as a click opens it (its option marked and in view). A searchable one opened on focus already.
    if (real === 'press' && !props.searchable) input.click();
  }, [real]);
  if (real) return <Select ref={ref} {...props} />;
  const { size, w, data, value, readOnly, disabled, searchable, leftSection, leftSectionWidth, styles } = props;
  const live = !readOnly && !disabled;
  return (
    <InputBase
      size={size}
      w={w}
      value={data.find((d) => d.value === value)?.label ?? ''}
      readOnly
      disabled={disabled}
      pointer={!searchable}
      leftSection={leftSection}
      leftSectionWidth={leftSectionWidth}
      rightSection={<Combobox.Chevron size={size} />}
      rightSectionPointerEvents="none"
      styles={styles as never}
      aria-label={props['aria-label']}
      aria-haspopup="listbox"
      aria-expanded={false}
      // No focus on the press (it would swap the field mid-click): the click swaps it.
      onMouseDown={live ? (e) => e.preventDefault() : undefined}
      onClick={live ? () => setReal('press') : undefined}
      onFocus={live ? () => setReal('focus') : undefined}
    />
  );
}
