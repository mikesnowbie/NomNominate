import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { processVoterBallot, aggregateGroup } from '@nomnominate/ahp';

interface BallotOption {
  id: string;
  name: string;
  emoji?: string;
  nominationCount: number;
}

interface ResultOption {
  id: string;
  name: string;
  emoji?: string;
  nominationCount: number;
  score: number;
}

interface SessionDoc {
  creatorUid: string;
  status: string;
  ballot?: BallotOption[];
}

interface BallotDoc {
  judgments: Record<string, number>;
}

export const tabulateResults = onCall({ region: 'us-east1' }, async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Must be signed in.');
  }

  const { sessionId } = request.data as { sessionId: string };
  if (!sessionId || typeof sessionId !== 'string') {
    throw new HttpsError('invalid-argument', 'sessionId is required.');
  }

  const db = getFirestore();
  const sessionRef = db.doc(`sessions/${sessionId}`);
  const sessionSnap = await sessionRef.get();

  if (!sessionSnap.exists) {
    throw new HttpsError('not-found', 'Session not found.');
  }

  const session = sessionSnap.data() as SessionDoc;

  if (request.auth.uid !== session.creatorUid) {
    throw new HttpsError('permission-denied', 'Only the session creator can tabulate results.');
  }

  if (session.status !== 'voting') {
    throw new HttpsError(
      'failed-precondition',
      `Session is not in voting status (current: ${session.status}).`
    );
  }

  const ballot = session.ballot ?? [];
  const optionIds = ballot.map((o) => o.id);

  // Read all submitted ballots
  const ballotsSnap = await db.collection(`sessions/${sessionId}/ballots`).get();

  const voterResults = ballotsSnap.docs.map((d) => {
    const data = d.data() as BallotDoc;
    return processVoterBallot(optionIds, data.judgments ?? {});
  });

  // Aggregate with AHP weighted geometric mean
  const priorityScores = aggregateGroup(optionIds, voterResults);

  // Build result array aligned with ballot order, then sort by score desc
  const result: ResultOption[] = ballot
    .map((option, i) => ({
      ...option,
      score: priorityScores[i] ?? 0,
    }))
    .sort((a, b) => b.score - a.score);

  await sessionRef.update({
    status: 'results',
    result,
    phaseChangedAt: FieldValue.serverTimestamp(),
  });

  return { success: true, winner: result[0]?.name ?? '' };
});
