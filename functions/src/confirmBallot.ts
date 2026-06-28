import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

interface BallotOption {
  id: string;
  name: string;
  emoji?: string;
  nominationCount: number;
}

interface SessionDoc {
  creatorUid: string;
  status: string;
  config?: { ballotCap?: number };
  ballotConfirmPending?: boolean;
}

function isValidBallotOption(item: unknown): item is BallotOption {
  if (typeof item !== 'object' || item === null) return false;
  const o = item as Record<string, unknown>;
  return (
    typeof o['id'] === 'string' &&
    o['id'].length > 0 &&
    typeof o['name'] === 'string' &&
    o['name'].length > 0 &&
    typeof o['nominationCount'] === 'number' &&
    (o['emoji'] === undefined || typeof o['emoji'] === 'string')
  );
}

export const confirmBallot = onCall({ region: 'us-east1' }, async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Must be signed in.');
  }

  const data = request.data as { sessionId: string; ballot: unknown };
  const { sessionId, ballot } = data;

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
    throw new HttpsError('permission-denied', 'Only the session creator can confirm the ballot.');
  }

  if (!session.ballotConfirmPending) {
    throw new HttpsError('failed-precondition', 'Session does not have a pending ballot to confirm.');
  }

  // Validate ballot input
  if (!Array.isArray(ballot) || ballot.length === 0) {
    throw new HttpsError('invalid-argument', 'ballot must be a non-empty array.');
  }

  const ballotCap = session.config?.ballotCap ?? 6;
  if (ballot.length > ballotCap) {
    throw new HttpsError('invalid-argument', `ballot may not exceed ${ballotCap} items.`);
  }

  if (!ballot.every(isValidBallotOption)) {
    throw new HttpsError('invalid-argument', 'Each ballot item must have id, name, and nominationCount.');
  }

  const validatedBallot: BallotOption[] = ballot;

  await sessionRef.update({
    ballot: validatedBallot,
    ballotConfirmPending: false,
    status: 'voting',
    phaseChangedAt: FieldValue.serverTimestamp(),
  });

  return { success: true };
});
