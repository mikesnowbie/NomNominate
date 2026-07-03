export interface BallotOption {
  id: string;
  name: string;
  emoji?: string;
  nominationCount: number;
}

export interface ResultOption extends BallotOption {
  score: number;
}

export function tabulateCore(
  ballot: BallotOption[],
  priorityScores: number[]
): { result: ResultOption[]; tieBreakMethod?: string } {
  const result: ResultOption[] = ballot
    .map((option, i) => ({ ...option, score: priorityScores[i] ?? 0 }))
    .sort((a, b) => {
      if (Math.abs(b.score - a.score) > 1e-6) return b.score - a.score;
      return b.nominationCount - a.nominationCount;
    });

  let tieBreakMethod: string | undefined;
  if (result.length >= 2 && Math.abs(result[0].score - result[1].score) < 1e-6) {
    if (result[0].nominationCount !== result[1].nominationCount) {
      tieBreakMethod = 'nominationCount';
    } else {
      if (Math.random() < 0.5) {
        [result[0], result[1]] = [result[1], result[0]];
      }
      tieBreakMethod = 'coinFlip';
    }
  }

  return { result, tieBreakMethod };
}
