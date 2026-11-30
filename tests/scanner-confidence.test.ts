import { confidence, type MethodResult } from '@/features/scanner/pipeline';

const result = (score: number, margin: number): MethodResult => ({ turned: false, margin, candidates: [{ scryfallId: 'a', name: 'A', set: 's', setName: 'S', cn: '1', score }] }) as MethodResult;

describe('scanner confidence', () => {
  it('uses the tuned recognizer’s limits', () => {
    // Shapes spanning two cards score about 0.45-0.55, so that's only "review".
    expect(confidence(result(0.55, 0.06))).toBe('review');
    expect(confidence(result(0.62, 0.1))).toBe('sure');
    expect(confidence(result(0.62, 0.03))).toBe('review');
    expect(confidence(result(0.35, 0.2))).toBe('unknown');
    expect(confidence(undefined)).toBe('unknown');
  });
});
