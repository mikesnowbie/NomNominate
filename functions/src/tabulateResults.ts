import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { processVoterBallot, aggregateGroup } from './ahp';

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

  // Empty-ballot guard — nothing to rank, close the session without a result
  if (ballot.length === 0) {
    await sessionRef.update({
      status: 'closed' as const,
      result: [],
      phaseChangedAt: FieldValue.serverTimestamp(),
    });
    return { success: false, winner: '' };
  }

  // Single-option short-circuit — no AHP needed
  if (ballot.length === 1) {
    const result: ResultOption[] = [{ ...ballot[0], score: 1.0 }];
    await sessionRef.update({
      status: 'results',
      result,
      voterCount: 0,
      notes: 'Only one option — easy choice!',
      phaseChangedAt: FieldValue.serverTimestamp(),
    });
    return { success: true, winner: result[0].name };
  }

  // Read all submitted ballots
  const ballotsSnap = await db.collection(`sessions/${sessionId}/ballots`).get();

  const voterResults = ballotsSnap.docs.map((d) => {
    const data = d.data() as BallotDoc;
    return processVoterBallot(optionIds, data.judgments ?? {});
  });

  // Aggregate with AHP weighted geometric mean
  const priorityScores = aggregateGroup(optionIds, voterResults);

  // Build result array aligned with ballot order; sort by score desc, then nominationCount desc
  const result: ResultOption[] = ballot
    .map((option, i) => ({
      ...option,
      score: priorityScores[i] ?? 0,
    }))
    .sort((a, b) => {
      if (Math.abs(b.score - a.score) > 1e-6) return b.score - a.score;
      return b.nominationCount - a.nominationCount;
    });

  // Detect tie at the top and apply three-step tiebreak
  let tieBreakMethod: string | undefined;
  if (result.length >= 2 && Math.abs(result[0].score - result[1].score) < 1e-6) {
    if (result[0].nominationCount !== result[1].nominationCount) {
      tieBreakMethod = 'nominationCount';
    } else {
      // Coin flip — swap winner randomly
      if (Math.random() < 0.5) {
        [result[0], result[1]] = [result[1], result[0]];
      }
      tieBreakMethod = 'coinFlip';
    }
  }

  await sessionRef.update({
    status: 'results',
    result,
    voterCount: voterResults.length,
    ...(tieBreakMethod ? { tieBreakMethod } : {}),
    phaseChangedAt: FieldValue.serverTimestamp(),
  });

  return { success: true, winner: result[0]?.name ?? '' };
});
