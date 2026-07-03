import { describe, it, expect } from 'vitest';
import { narrowCore, isValidBallotOption, type NominationDoc } from './orchestration';
import { normalizeKey } from './nominations';

function nom(text: string, submittedBy: string[], emoji?: string): NominationDoc {
  return {
    text,
    // Same normalization submitNominations applies when writing nomination docs
    normalizedKey: normalizeKey(text),
    ...(emoji ? { emoji } : {}),
    submittedBy,
  };
}

describe('narrowCore', () => {
  it('dedupes to <= cap and auto-opens voting', () => {
    // 8 nominations with 2 duplicates → 6 unique, cap 6 → auto
    const noms = [
      nom('Tacos', ['p1'], '🌮'),
      nom('tacos', ['p2']), // dup of Tacos
      nom('Pizza', ['p1']),
      nom('PIZZA!', ['p3']), // dup of Pizza
      nom('Sushi', ['p2']),
      nom('Burgers', ['p3']),
      nom('Thai', ['p1']),
      nom('BBQ', ['p2']),
    ];
    const outcome = narrowCore(noms, 6);
    expect(outcome.mode).toBe('auto');
    if (outcome.mode !== 'auto') return;
    expect(outcome.ballot).toHaveLength(6);
    // Duplicates get the union of submitters
    const tacos = outcome.ballot.find((o) => o.name.toLowerCase().includes('taco'));
    expect(tacos?.nominationCount).toBe(2);
    // Emoji survives from whichever nomination in the group had one
    expect(tacos?.emoji).toBe('🌮');
    // Sorted by nominationCount desc first
    expect(outcome.ballot[0].nominationCount).toBeGreaterThanOrEqual(
      outcome.ballot[outcome.ballot.length - 1].nominationCount
    );
  });

  it('proposes a top-N ballot when uniques exceed the cap', () => {
    const noms = Array.from({ length: 9 }, (_, i) => nom(`Option ${i}`, [`p${i % 3}`]));
    const outcome = narrowCore(noms, 6);
    expect(outcome.mode).toBe('confirm-pending');
    if (outcome.mode !== 'confirm-pending') return;
    expect(outcome.proposedBallot).toHaveLength(6);
  });

  it('handles zero nominations (empty auto ballot)', () => {
    const outcome = narrowCore([], 6);
    expect(outcome.mode).toBe('auto');
    if (outcome.mode !== 'auto') return;
    expect(outcome.ballot).toHaveLength(0);
  });

  it('picks the most-submitted text variant for a duplicate group', () => {
    const noms = [
      nom("McDonald's", ['p1']),
      nom("McDonald's", ['p2']),
      nom('mcdonalds', ['p3']),
    ];
    const outcome = narrowCore(noms, 6);
    if (outcome.mode !== 'auto') throw new Error('expected auto');
    expect(outcome.ballot).toHaveLength(1);
    expect(outcome.ballot[0].name).toBe("McDonald's");
    expect(outcome.ballot[0].nominationCount).toBe(3);
  });
});

describe('isValidBallotOption', () => {
  it('accepts a well-formed option', () => {
    expect(isValidBallotOption({ id: 'a', name: 'Tacos', nominationCount: 2 })).toBe(true);
    expect(isValidBallotOption({ id: 'a', name: 'Tacos', nominationCount: 2, emoji: '🌮' })).toBe(true);
  });

  it('rejects malformed options', () => {
    expect(isValidBallotOption(null)).toBe(false);
    expect(isValidBallotOption({ id: '', name: 'Tacos', nominationCount: 2 })).toBe(false);
    expect(isValidBallotOption({ id: 'a', name: '', nominationCount: 2 })).toBe(false);
    expect(isValidBallotOption({ id: 'a', name: 'Tacos' })).toBe(false);
    expect(isValidBallotOption({ id: 'a', name: 'Tacos', nominationCount: 2, emoji: 3 })).toBe(false);
  });
});
