/**
 * Pure, framework-free AHP math module.
 *
 * Implements the single-level Analytic Hierarchy Process as specified in
 * docs/ahp-method.md: geometric-mean priority vectors, Saaty consistency ratios,
 * CR-based voter down-weighting, and weighted geometric-mean group aggregation.
 *
 * Runs in each voter's browser (live CR label) and in the host's browser
 * (final tabulation). No runtime dependencies.
 */

/** Saaty Random Index lookup (n → RI). */
const RI: Record<number, number> = {
  1: 0,
  2: 0,
  3: 0.58,
  4: 0.9,
  5: 1.12,
  6: 1.24,
  7: 1.32,
  8: 1.41,
};

/**
 * Build an n×n positive-reciprocal comparison matrix from pairwise judgments.
 *
 * pairKey format: `"${smallerId}__${largerId}"` where the two IDs are sorted
 * lexicographically. This is the canonical key used in Firestore `ballots.judgments`.
 *
 * Signed Saaty value `s`:
 *   s > 0  → the option whose ID is lexicographically smaller is preferred at
 *             intensity |s|.
 *   s < 0  → the option whose ID is lexicographically larger is preferred at
 *             intensity |s|.
 *   s = 1  → equal (or key absent, defaulting to 1).
 *
 * Valid intensities are 1–9; the sign encodes direction.
 * The returned matrix is indexed by the position of each optionId in the
 * supplied array, so M[i][j] reflects optionIds[i] vs optionIds[j].
 */
export function buildMatrix(
  optionIds: string[],
  judgments: Record<string, number>,
): number[][] {
  const n = optionIds.length;
  const idxOf = new Map(optionIds.map((id, i) => [id, i]));
  // Start with identity (diagonal 1s, will be filled for off-diagonal pairs).
  const M: number[][] = Array.from({ length: n }, () => Array(n).fill(1));

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const idI = optionIds[i];
      const idJ = optionIds[j];
      // Canonical pair key: smaller id first.
      const [keyA, keyB] = idI < idJ ? [idI, idJ] : [idJ, idI];
      const pairKey = `${keyA}__${keyB}`;
      const s = judgments[pairKey] ?? 1;
      const intensity = Math.max(1, Math.abs(s));

      const iA = idxOf.get(keyA)!;
      const iB = idxOf.get(keyB)!;

      if (s >= 0) {
        // keyA preferred (or equal)
        M[iA][iB] = intensity;
        M[iB][iA] = 1 / intensity;
      } else {
        // keyB preferred
        M[iA][iB] = 1 / intensity;
        M[iB][iA] = intensity;
      }
    }
  }

  return M;
}

/**
 * Compute the normalized geometric-mean priority vector from a comparison matrix.
 *
 * For each row i: g[i] = (∏_j M[i][j])^(1/n), then priority[i] = g[i] / Σg.
 * The returned array is aligned with the matrix row order (= optionIds order).
 * Values sum to 1.
 */
export function computePriorityVector(matrix: number[][]): number[] {
  const n = matrix.length;
  const geoMeans = matrix.map((row) => {
    const product = row.reduce((acc, v) => acc * v, 1);
    return Math.pow(product, 1 / n);
  });
  const sum = geoMeans.reduce((a, b) => a + b, 0);
  return geoMeans.map((g) => g / sum);
}

/**
 * Compute the Consistency Ratio (CR) for a voter's comparison matrix.
 *
 * λ_max = avg_i((M · priority)[i] / priority[i])
 * CI    = (λ_max - n) / (n - 1)
 * CR    = CI / RI[n]
 *
 * Returns 0 for n ≤ 2 (RI = 0, ratio undefined → treat as fully consistent).
 */
export function computeConsistencyRatio(
  matrix: number[][],
  priority: number[],
): number {
  const n = matrix.length;
  if (n <= 2) return 0;

  let lambdaSum = 0;
  for (let i = 0; i < n; i++) {
    const mp_i = matrix[i].reduce((acc, v, j) => acc + v * priority[j], 0);
    lambdaSum += mp_i / priority[i];
  }
  const lambdaMax = lambdaSum / n;

  const CI = (lambdaMax - n) / (n - 1);
  const ri = RI[n] ?? 1.41; // fallback for n > 8
  return CI / ri;
}

/**
 * Voter weight for group aggregation: w_v = min(1, 0.10 / CR_v).
 *
 * CR ≤ 0.10 → w = 1 (fully consistent).
 * CR = 0.20 → w = 0.5; CR = 0.40 → w = 0.25.
 * CR ≤ 0    → w = 1 (degenerate case: n ≤ 2 or perfectly consistent).
 *
 * See docs/ahp-method.md §4 and docs/decisions.md 13.
 */
export function voterWeight(cr: number): number {
  if (cr <= 0) return 1;
  return Math.min(1, 0.1 / cr);
}

export interface VoterResult {
  /** Preference weights per option, aligned with optionIds, summing to 1. */
  priorityVector: number[];
  /** Saaty Consistency Ratio for this voter's judgments. */
  consistencyRatio: number;
  /** Down-weighting factor w_v = min(1, 0.10/CR); 1 if CR ≤ 0.10. */
  weight: number;
}

/**
 * Process a single voter's pairwise ballot into a priority vector and
 * consistency info, ready for group aggregation.
 */
export function processVoterBallot(
  optionIds: string[],
  judgments: Record<string, number>,
): VoterResult {
  const matrix = buildMatrix(optionIds, judgments);
  const priorityVector = computePriorityVector(matrix);
  const consistencyRatio = computeConsistencyRatio(matrix, priorityVector);
  const weight = voterWeight(consistencyRatio);
  return { priorityVector, consistencyRatio, weight };
}

/**
 * Aggregate individual voter priority vectors into a single group ranking using
 * weighted geometric mean (Aggregation of Individual Priorities, AIP).
 *
 * G[o] = (∏_v priority_v[o]^w_v)^(1/Σw_v)
 * finalScore[o] = G[o] / Σ_k G[k]   (normalized, sums to 1)
 *
 * When all voters are consistent (w_v = 1), reduces to the plain geometric mean.
 * Returns normalized scores aligned with optionIds order.
 *
 * See docs/ahp-method.md §5 and docs/decisions.md 13.
 */
export function aggregateGroup(
  optionIds: string[],
  voterResults: VoterResult[],
): number[] {
  if (voterResults.length === 0) {
    return optionIds.map(() => 1 / optionIds.length);
  }

  const totalWeight = voterResults.reduce((sum, v) => sum + v.weight, 0);
  if (totalWeight === 0) {
    return optionIds.map(() => 1 / optionIds.length);
  }

  const G = optionIds.map((_, o) => {
    const weightedProduct = voterResults.reduce(
      (acc, v) => acc * Math.pow(v.priorityVector[o], v.weight),
      1,
    );
    return Math.pow(weightedProduct, 1 / totalWeight);
  });

  const sumG = G.reduce((a, b) => a + b, 0);
  return G.map((g) => g / sumG);
}
