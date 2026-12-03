import { describe, expect, it } from 'vitest';
import { finishLabel, finishWord, isShiny } from '@/lib/format';

describe('Finish words', () => {
  it('makes foil and etched shine, not non-foil', () => {
    expect(isShiny('foil')).toBe(true);
    expect(isShiny('etched')).toBe(true);
    expect(isShiny('nonFoil')).toBe(false);
    expect(isShiny(undefined)).toBe(false);
    expect(isShiny(null)).toBe(false);
  });

  it('writes a foil with its ✦ in plain strings, and leaves the label alone', () => {
    expect(finishWord('foil')).toBe('✦ Foil');
    expect(finishWord('etched')).toBe('✦ Etched');
    expect(finishWord('nonFoil')).toBe('Non-foil');
    // CSVs and filters keep the plain label.
    expect(finishLabel('foil')).toBe('Foil');
  });
});
