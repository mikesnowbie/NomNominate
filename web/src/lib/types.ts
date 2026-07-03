export interface BallotOption {
  id: string;
  name: string;
  emoji?: string;
  nominationCount: number;
}

export interface StandardOption {
  id: string;
  name: string;
  emoji?: string;
  addedAt: unknown; // Firestore Timestamp — typed as unknown to avoid import
}
