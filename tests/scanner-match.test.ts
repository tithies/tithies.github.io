import { nameMargin } from '@/features/scanner/match';

describe('search hits', () => {
  it('measures the lead over the first other name', () => {
    const names = ['Sol Ring', 'Sol Ring', 'Counterspell'];
    const hits = [
      { index: 0, score: 0.9 },
      { index: 1, score: 0.85 },
      { index: 2, score: 0.6 },
    ];
    expect(nameMargin(hits, (i) => names[i])).toBeCloseTo(0.3, 6);
    expect(nameMargin(hits.slice(0, 2), (i) => names[i])).toBeCloseTo(0.05, 6);
    expect(nameMargin([], (i) => names[i])).toBe(0);
  });
});
