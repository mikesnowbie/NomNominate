import { describe, it, expect, vi, afterEach } from 'vitest';
import { tabulateCore } from './tabulateCore';

afterEach(() => vi.restoreAllMocks());

const TWO_OPTIONS = [
  { id: 'a', name: 'Alpha', nominationCount: 3 },
  { id: 'b', name: 'Beta', nominationCount: 2 },
];

describe('tabulateCore', () => {
  it('ranks by score descending', () => {
    const { result, tieBreakMethod } = tabulateCore(TWO_OPTIONS, [0.7, 0.3]);
    expect(result[0].name).toBe('Alpha');
    expect(result[1].name).toBe('Beta');
    expect(tieBreakMethod).toBeUndefined();
  });

  it('single option: returns it with its score unchanged', () => {
    const single = [{ id: 'x', name: 'Solo', nominationCount: 1 }];
    const { result, tieBreakMethod } = tabulateCore(single, [1.0]);
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('Solo');
    expect(result[0].score).toBe(1.0);
    expect(tieBreakMethod).toBeUndefined();
  });

  it('breaks score tie by nominationCount (higher wins)', () => {
    const tied = [
      { id: 'a', name: 'Alpha', nominationCount: 1 },
      { id: 'b', name: 'Beta', nominationCount: 4 },
    ];
    const { result, tieBreakMethod } = tabulateCore(tied, [0.5, 0.5]);
    expect(result[0].name).toBe('Beta');
    expect(tieBreakMethod).toBe('nominationCount');
  });

  it('coin flip: swaps when Math.random() < 0.5', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const tied = [
      { id: 'a', name: 'Alpha', nominationCount: 2 },
      { id: 'b', name: 'Beta', nominationCount: 2 },
    ];
    const { result, tieBreakMethod } = tabulateCore(tied, [0.5, 0.5]);
    expect(tieBreakMethod).toBe('coinFlip');
    expect(result[0].name).toBe('Beta');
  });

  it('coin flip: no swap when Math.random() >= 0.5', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.9);
    const tied = [
      { id: 'a', name: 'Alpha', nominationCount: 2 },
      { id: 'b', name: 'Beta', nominationCount: 2 },
    ];
    const { result, tieBreakMethod } = tabulateCore(tied, [0.5, 0.5]);
    expect(tieBreakMethod).toBe('coinFlip');
    expect(result[0].name).toBe('Alpha');
  });
});
