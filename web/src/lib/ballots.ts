import { doc, setDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { getClientDb } from './firebase';

export interface BallotSubmission {
  judgments: Record<string, number>; // pairKey → signed Saaty value
  cr: number;
  voterWeight: number;
}

export async function submitBallot(
  sessionId: string,
  participantId: string,
  submission: BallotSubmission,
): Promise<void> {
  const db = getClientDb();

  await Promise.all([
    setDoc(doc(db, 'sessions', sessionId, 'ballots', participantId), {
      judgments: submission.judgments,
      cr: submission.cr,
      voterWeight: submission.voterWeight,
      submittedAt: serverTimestamp(),
    }),
    updateDoc(doc(db, 'sessions', sessionId, 'participants', participantId), {
      votesSubmitted: true,
    }),
  ]);
}
