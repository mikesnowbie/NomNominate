import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

interface BallotOption {
  id: string;
  name: string;
  emoji?: string;
  nominationCount: number;
}

interface NominationDoc {
  text: string;
  normalizedKey: string;
  emoji?: string;
  submittedBy: string[];
}

interface SessionDoc {
  creatorUid: string;
  status: string;
  config?: { ballotCap?: number };
  ballotConfirmPending?: boolean;
}

export const narrowBallot = onCall({ region: 'us-east1' }, async (request) => {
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
    throw new HttpsError('permission-denied', 'Only the session creator can start voting.');
  }

  if (session.status !== 'nominating') {
    throw new HttpsError('failed-precondition', `Session is not in nominating status (current: ${session.status}).`);
  }

  // Read all nominations
  const nominationsSnap = await db
    .collection(`sessions/${sessionId}/nominations`)
    .get();

  const nominations = nominationsSnap.docs.map((d) => d.data() as NominationDoc);

  // De-duplicate by normalizedKey
  const groups = new Map<string, NominationDoc[]>();
  for (const nom of nominations) {
    const key = nom.normalizedKey;
    const existing = groups.get(key);
    if (existing) {
      existing.push(nom);
    } else {
      groups.set(key, [nom]);
    }
  }

  // Build ballot options from groups
  const deduped: BallotOption[] = [];
  for (const [, group] of groups) {
    // Most-submitted text (by frequency in the group)
    const textFreq = new Map<string, number>();
    for (const nom of group) {
      textFreq.set(nom.text, (textFreq.get(nom.text) ?? 0) + 1);
    }
    let bestText = '';
    let bestCount = -1;
    for (const [text, count] of textFreq) {
      if (count > bestCount || (count === bestCount && text < bestText)) {
        bestText = text;
        bestCount = count;
      }
    }

    // First non-empty emoji
    let emoji: string | undefined;
    for (const nom of group) {
      if (nom.emoji && nom.emoji.trim().length > 0) {
        emoji = nom.emoji;
        break;
      }
    }

    // Unique participants across the group
    const participants = new Set<string>();
    for (const nom of group) {
      for (const pid of nom.submittedBy) {
        participants.add(pid);
      }
    }

    deduped.push({
      id: crypto.randomUUID(),
      name: bestText,
      ...(emoji !== undefined ? { emoji } : {}),
      nominationCount: participants.size,
    });
  }

  // Sort by nominationCount desc, then name asc
  deduped.sort((a, b) => {
    if (b.nominationCount !== a.nominationCount) {
      return b.nominationCount - a.nominationCount;
    }
    return a.name.localeCompare(b.name);
  });

  const ballotCap = session.config?.ballotCap ?? 6;

  if (deduped.length <= ballotCap) {
    // Auto mode: write ballot and advance to voting
    await sessionRef.update({
      ballot: deduped,
      status: 'voting',
      phaseChangedAt: FieldValue.serverTimestamp(),
    });
    return { success: true, mode: 'auto' };
  } else {
    // Confirm-pending mode: write proposedBallot (top N) and flag
    const proposedBallot = deduped.slice(0, ballotCap);
    await sessionRef.update({
      proposedBallot,
      ballotConfirmPending: true,
    });
    return { success: true, mode: 'confirm-pending' };
  }
});
