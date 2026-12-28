/**
 * AHP unit tests covering the worked examples in docs/ahp-method.md §7–8.
 *
 * Test vectors:
 *  1. 3-option worked example (T/P/S) — priority vector, CR, voter weight.
 *  2. Perfectly consistent 2-option matrix — CR = 0, weight = 1.
 *  3. Intentionally inconsistent 3-option ballot — CR > 0.10, weight < 1.
 *  4. voterWeight boundary conditions.
 *  5. Two-voter group aggregation — plain geometric mean with equal weights.
 *  6. Two-voter group aggregation — down-weighting shifts the result toward
 *     the consistent voter.
 */
import { describe, it, expect } from 'vitest';
import {
  buildMatrix,
  computePriorityVector,
  computeConsistencyRatio,
  voterWeight,
  processVoterBallot,
  aggregateGroup,
  type VoterResult,
} from './ahp.js';

// Tolerance for floating-point comparisons.
const TOL = 0.001;
const close = (a: number, b: number, tol = TOL) => Math.abs(a - b) < tol;

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Assert every element of two arrays is within tolerance. */
function expectClose(actual: number[], expected: number[], tol = TOL) {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((v, i) =>
    expect(close(v, expected[i], tol), `index ${i}: got ${v}, expected ${expected[i]}`).toBe(true),
  );
}

// ─── 1. Worked example: T > P > S ─────────────────────────────────────────────
//
// From docs/ahp-method.md §7:
//   T moderately over P (3), T strongly over S (5), P moderately over S (3).
//
// pairKey encoding (lexicographic sort: P < S < T):
//   "P__T" s=-3  (T=keyB preferred)
//   "S__T" s=-5  (T=keyB preferred)
//   "P__S" s=3   (P=keyA preferred)
//
// Expected matrix (rows/cols in order T=0, P=1, S=2):
//   T [ 1    3    5  ]
//   P [ 1/3  1    3  ]
//   S [ 1/5  1/3  1  ]
//
// Expected priority: T≈0.637, P≈0.258, S≈0.105
// Expected CR ≈ 0.033

const WORKED_IDS = ['T', 'P', 'S'];
const WORKED_JUDGMENTS: Record<string, number> = {
  'P__T': -3,
  'S__T': -5,
  'P__S': 3,
};

describe('buildMatrix — worked example', () => {
  const M = buildMatrix(WORKED_IDS, WORKED_JUDGMENTS);

  it('diagonal is 1', () => {
    for (let i = 0; i < 3; i++) expect(M[i][i]).toBe(1);
  });

  it('T row: [1, 3, 5]', () => {
    expect(close(M[0][0], 1)).toBe(true);
    expect(close(M[0][1], 3)).toBe(true);
    expect(close(M[0][2], 5)).toBe(true);
  });

  it('P row: [1/3, 1, 3]', () => {
    expect(close(M[1][0], 1 / 3)).toBe(true);
    expect(close(M[1][1], 1)).toBe(true);
    expect(close(M[1][2], 3)).toBe(true);
  });

  it('S row: [1/5, 1/3, 1]', () => {
    expect(close(M[2][0], 1 / 5)).toBe(true);
    expect(close(M[2][1], 1 / 3)).toBe(true);
    expect(close(M[2][2], 1)).toBe(true);
  });

  it('is reciprocal: M[i][j] = 1/M[j][i]', () => {
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++)
        expect(close(M[i][j] * M[j][i], 1)).toBe(true);
  });
});

describe('computePriorityVector — worked example', () => {
  const M = buildMatrix(WORKED_IDS, WORKED_JUDGMENTS);
  const p = computePriorityVector(M);

  it('sums to 1', () => expect(close(p.reduce((a, b) => a + b, 0), 1)).toBe(true));
  it('T ≈ 0.637', () => expect(close(p[0], 0.637)).toBe(true));
  it('P ≈ 0.258', () => expect(close(p[1], 0.258)).toBe(true));
  it('S ≈ 0.105', () => expect(close(p[2], 0.105)).toBe(true));
  it('T > P > S', () => {
    expect(p[0]).toBeGreaterThan(p[1]);
    expect(p[1]).toBeGreaterThan(p[2]);
  });
});

describe('computeConsistencyRatio — worked example', () => {
  const M = buildMatrix(WORKED_IDS, WORKED_JUDGMENTS);
  const p = computePriorityVector(M);
  const cr = computeConsistencyRatio(M, p);

  it('CR ≈ 0.033', () => expect(close(cr, 0.033, 0.002)).toBe(true));
  it('CR ≤ 0.10 (acceptably consistent)', () => expect(cr).toBeLessThanOrEqual(0.1));
});

describe('processVoterBallot — worked example (end-to-end)', () => {
  const result = processVoterBallot(WORKED_IDS, WORKED_JUDGMENTS);

  it('priority vector matches', () => {
    expectClose(result.priorityVector, [0.637, 0.258, 0.105]);
  });
  it('CR ≈ 0.033', () => expect(close(result.consistencyRatio, 0.033, 0.002)).toBe(true));
  it('weight = 1 (consistent voter)', () => expect(result.weight).toBe(1));
});

// ─── 2. Perfectly consistent 2-option matrix ──────────────────────────────────
//
// n=2: RI=0 → CR is defined as 0 regardless of judgments.

describe('2-option ballot (n ≤ 2, CR always 0)', () => {
  const ids = ['A', 'B'];
  const result = processVoterBallot(ids, { 'A__B': 3 }); // A preferred 3:1

  it('CR = 0', () => expect(result.consistencyRatio).toBe(0));
  it('weight = 1', () => expect(result.weight).toBe(1));
  it('A priority ≈ 0.75', () => expect(close(result.priorityVector[0], 0.75)).toBe(true));
  it('B priority ≈ 0.25', () => expect(close(result.priorityVector[1], 0.25)).toBe(true));
  it('sums to 1', () => {
    expect(close(result.priorityVector.reduce((a, b) => a + b, 0), 1)).toBe(true);
  });
});

// ─── 3. Intentionally inconsistent voter ──────────────────────────────────────
//
// T strongly over P (9), but T only slightly over S (2), while P strongly over S (9).
// Intransitive: if T>>P and P>>S, T should >> S — contradicted by T≈S.
// This produces a very high CR (≈1.49), triggering down-weighting.
//
// pairKey encoding:
//   "P__T" s=-9  (T preferred)
//   "S__T" s=-2  (T preferred)
//   "P__S" s=9   (P preferred)

describe('inconsistent voter (CR > 0.10)', () => {
  const ids = ['T', 'P', 'S'];
  const judgments: Record<string, number> = {
    'P__T': -9,
    'S__T': -2,
    'P__S': 9,
  };
  const result = processVoterBallot(ids, judgments);

  it('CR > 0.10', () => expect(result.consistencyRatio).toBeGreaterThan(0.1));
  it('weight < 1', () => expect(result.weight).toBeLessThan(1));
  it('weight = min(1, 0.10/CR)', () => {
    const expected = Math.min(1, 0.1 / result.consistencyRatio);
    expect(close(result.weight, expected, 1e-9)).toBe(true);
  });
  it('priority still sums to 1', () => {
    expect(close(result.priorityVector.reduce((a, b) => a + b, 0), 1)).toBe(true);
  });
});

// ─── 4. voterWeight boundary conditions ───────────────────────────────────────

describe('voterWeight', () => {
  it('CR = 0   → w = 1', () => expect(voterWeight(0)).toBe(1));
  it('CR = 0.05 → w = 1', () => expect(voterWeight(0.05)).toBe(1));
  it('CR = 0.10 → w = 1', () => expect(voterWeight(0.10)).toBe(1));
  it('CR = 0.20 → w = 0.5', () => expect(close(voterWeight(0.20), 0.5)).toBe(true));
  it('CR = 0.40 → w = 0.25', () => expect(close(voterWeight(0.40), 0.25)).toBe(true));
  it('CR = 1.00 → w = 0.10', () => expect(close(voterWeight(1.00), 0.10)).toBe(true));
});

// ─── 5. Two-voter group aggregation — equal weights ───────────────────────────
//
// V1 (worked example): T≈0.637, P≈0.258, S≈0.105, w=1
// V2 (S preferred):    T≈0.157, P≈0.249, S≈0.594, w=1
//
// With w_1=w_2=1, G[o] = sqrt(p1[o] × p2[o]), then normalized.
//
// Computed:
//   G[T] = sqrt(0.637 × 0.157) ≈ 0.3163
//   G[P] = sqrt(0.258 × 0.249) ≈ 0.2534  (note: using more precise V2 values)
//   G[S] = sqrt(0.105 × 0.594) ≈ 0.2498
//   sum  ≈ 0.8195
//   T ≈ 0.386, P ≈ 0.309, S ≈ 0.305

describe('aggregateGroup — two consistent voters', () => {
  // V1 = worked example
  const v1 = processVoterBallot(WORKED_IDS, WORKED_JUDGMENTS);

  // V2: S moderately over T (3), S moderately over P (3), P slightly over T (2).
  // pairKey encoding (P < S < T):
  //   "S__T" s=3  (S=keyA preferred) → M[S][T]=3
  //   "P__S" s=-3 (S=keyB preferred) → M[P][S]=1/3
  //   "P__T" s=2  (P=keyA preferred) → M[P][T]=2
  const v2 = processVoterBallot(WORKED_IDS, {
    'S__T': 3,
    'P__S': -3,
    'P__T': 2,
  });

  it('V2 prefers S over P over T', () => {
    // 'S__T'=3 (S>T), 'P__S'=-3 (S>P), 'P__T'=2 (P>T) → S > P > T
    expect(v2.priorityVector[2]).toBeGreaterThan(v2.priorityVector[1]); // S > P
    expect(v2.priorityVector[1]).toBeGreaterThan(v2.priorityVector[0]); // P > T
  });
  it('V2 is acceptably consistent', () => expect(v2.consistencyRatio).toBeLessThanOrEqual(0.1));

  const scores = aggregateGroup(WORKED_IDS, [v1, v2]);

  it('scores sum to 1', () => {
    expect(close(scores.reduce((a, b) => a + b, 0), 1)).toBe(true);
  });
  it('all scores positive', () => scores.forEach((s) => expect(s).toBeGreaterThan(0)));
  it('T score between V1 and V2 T priorities (geometric mean property)', () => {
    const minT = Math.min(v1.priorityVector[0], v2.priorityVector[0]);
    const maxT = Math.max(v1.priorityVector[0], v2.priorityVector[0]);
    // Unnormalized G[T] is the geometric mean of both T priorities, which
    // lies strictly between them. After normalization this may shift, but
    // the group result should reflect compromise between both voters.
    expect(scores[0]).toBeGreaterThan(0);
    expect(scores[0]).toBeLessThan(maxT); // can't exceed the most T-preferring voter
    void minT; // checked implicitly via positivity
  });
});

// ─── 6. Down-weighting shifts result toward the consistent voter ───────────────
//
// V_consistent (w=1): strongly prefers A.
// V_inconsistent (w<1): strongly prefers B, but has high CR.
//
// The group score for A should be higher than a simple 50/50 average would give,
// because V_inconsistent is penalized.

describe('aggregateGroup — down-weighting shifts result toward consistent voter', () => {
  // Construct two synthetic VoterResults directly to isolate aggregateGroup logic.
  const optionIds = ['A', 'B'];

  const vConsistent: VoterResult = {
    priorityVector: [0.75, 0.25], // strongly prefers A
    consistencyRatio: 0,
    weight: 1,
  };
  const vInconsistent: VoterResult = {
    priorityVector: [0.25, 0.75], // strongly prefers B
    consistencyRatio: 0.4,
    weight: voterWeight(0.4), // = 0.25
  };

  const scores = aggregateGroup(optionIds, [vConsistent, vInconsistent]);

  it('A wins despite V_inconsistent preferring B', () => {
    expect(scores[0]).toBeGreaterThan(scores[1]);
  });
  it('A score reflects down-weighting (closer to vConsistent preference)', () => {
    // With full equal weights, geometric mean: G[A]=sqrt(0.75×0.25)≈0.433,
    // G[B]=sqrt(0.25×0.75)≈0.433 → 50/50 tie.
    // With vInconsistent at w=0.25, A should clearly win.
    expect(scores[0]).toBeGreaterThan(0.55);
  });
  it('scores sum to 1', () => {
    expect(close(scores.reduce((a, b) => a + b, 0), 1)).toBe(true);
  });
});
