import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { processVoterBallot, aggregateGroup } from './ahp';
import { tabulateCore, type BallotOption, type ResultOption } from './tabulateCore';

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

  const { result, tieBreakMethod } = tabulateCore(ballot, priorityScores);

  await db.runTransaction(async (transaction) => {
    const currentSnap = await transaction.get(sessionRef);
    const currentStatus = (currentSnap.data() as SessionDoc).status;
    if (currentStatus !== 'voting') {
      throw new HttpsError(
        'failed-precondition',
        `Session status changed during tabulation (now: ${currentStatus}).`
      );
    }
    transaction.update(sessionRef, {
      status: 'results',
      result,
      voterCount: voterResults.length,
      ...(tieBreakMethod ? { tieBreakMethod } : {}),
      phaseChangedAt: FieldValue.serverTimestamp(),
    });
  });

  return { success: true, winner: result[0]?.name ?? '' };
});
