/**
 * Client-side session orchestration.
 *
 * These replace the former Cloud Functions (narrowBallot, confirmBallot,
 * tabulateResults). They run in the creator's browser and are authorized by
 * the Firestore security rules (creator-only session updates). The pure
 * cores take plain data and return update payloads so they are unit-testable
 * without emulators; the thin wrappers do the Firestore reads and writes.
 */

import {
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  runTransaction,
  serverTimestamp,
  updateDoc,
  type DocumentReference,
  type Firestore,
} from 'firebase/firestore';
import { getClientDb } from '@/lib/firebase';
import { processVoterBallot, aggregateGroup } from '@/lib/ahp';
import { tabulateCore, type ResultOption } from '@/lib/tabulateCore';
import type { BallotOption } from '@/lib/types';

// ---------------------------------------------------------------------------
// Narrowing core (pure)
// ---------------------------------------------------------------------------

export interface NominationDoc {
  text: string;
  normalizedKey: string;
  emoji?: string;
  submittedBy: string[];
}

export type NarrowOutcome =
  | { mode: 'auto'; ballot: BallotOption[] }
  | { mode: 'confirm-pending'; proposedBallot: BallotOption[] };

/**
 * De-duplicate nominations by normalizedKey and build ballot options.
 * If the deduped count fits the cap, voting opens automatically; otherwise
 * the top-N ballot is proposed for creator confirmation.
 */
export function narrowCore(nominations: NominationDoc[], ballotCap: number): NarrowOutcome {
  const groups = new Map<string, NominationDoc[]>();
  for (const nom of nominations) {
    const existing = groups.get(nom.normalizedKey);
    if (existing) {
      existing.push(nom);
    } else {
      groups.set(nom.normalizedKey, [nom]);
    }
  }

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

  if (deduped.length <= ballotCap) {
    return { mode: 'auto', ballot: deduped };
  }
  return { mode: 'confirm-pending', proposedBallot: deduped.slice(0, ballotCap) };
}

// ---------------------------------------------------------------------------
// Ballot validation (pure)
// ---------------------------------------------------------------------------

export function isValidBallotOption(item: unknown): item is BallotOption {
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

// ---------------------------------------------------------------------------
// Firestore wrappers (creator-authorized writes)
// ---------------------------------------------------------------------------

interface SessionDoc {
  creatorUid: string;
  status: string;
  config?: { ballotCap?: number };
  ballotConfirmPending?: boolean;
  ballot?: BallotOption[];
}

interface BallotDoc {
  judgments: Record<string, number>;
}

/**
 * Nominations and ballots are participant-writable and the rules do not
 * validate document shape, so orchestration must not trust them: a malformed
 * nomination would otherwise crash narrowing forever (docs are undeletable),
 * and a non-finite judgment value would poison every AHP score.
 */
function isNominationDoc(n: unknown): n is NominationDoc {
  if (typeof n !== 'object' || n === null) return false;
  const o = n as Record<string, unknown>;
  return (
    typeof o.text === 'string' &&
    typeof o.normalizedKey === 'string' &&
    Array.isArray(o.submittedBy) &&
    (o.emoji === undefined || typeof o.emoji === 'string')
  );
}

function sanitizeJudgments(raw: unknown): Record<string, number> {
  if (typeof raw !== 'object' || raw === null) return {};
  return Object.fromEntries(
    Object.entries(raw).filter(
      ([, v]) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 9
    )
  ) as Record<string, number>;
}

/**
 * Transactional session write that aborts unless the session is still in
 * 'voting' — guards every result-writing path against a double-click on
 * "Tabulate results" or a concurrent phase change.
 */
async function updateIfVoting(
  db: Firestore,
  sessionRef: DocumentReference,
  payload: Record<string, unknown>
): Promise<void> {
  await runTransaction(db, async (transaction) => {
    const currentSnap = await transaction.get(sessionRef);
    const currentStatus = (currentSnap.data() as SessionDoc | undefined)?.status;
    if (currentStatus !== 'voting') {
      throw new Error(`Session status changed during tabulation (now: ${currentStatus}).`);
    }
    transaction.update(sessionRef, payload);
  });
}

/** Result fields for a ballot with one option: nothing to compare, so it wins. */
function singleOptionResult(option: BallotOption) {
  const result: ResultOption[] = [{ ...option, score: 1.0 }];
  return {
    status: 'results',
    result,
    voterCount: 0,
    notes: 'Only one option. Easy choice!',
    phaseChangedAt: serverTimestamp(),
  };
}

/** Session fields that settle the ballot: open voting, or skip it when only one option exists. */
function settleBallot(ballot: BallotOption[]) {
  return ballot.length === 1
    ? { ballot, ...singleOptionResult(ballot[0]) }
    : { ballot, status: 'voting', phaseChangedAt: serverTimestamp() };
}

/**
 * Close nominations: de-duplicate, and either settle the ballot (it fits the
 * cap) or propose a top-N ballot for creator confirmation.
 */
export async function narrowBallot(sessionId: string): Promise<void> {
  const db = getClientDb();
  const sessionRef = doc(db, 'sessions', sessionId);
  // Server-only reads: a cached/offline read here could commit a phase
  // transition computed from stale or empty data. Failing fast is correct.
  const sessionSnap = await getDocFromServer(sessionRef);
  if (!sessionSnap.exists()) {
    throw new Error('Session not found.');
  }
  const session = sessionSnap.data() as SessionDoc;
  if (session.status !== 'nominating') {
    throw new Error(`Session is not in nominating status (current: ${session.status}).`);
  }

  const nominationsSnap = await getDocsFromServer(collection(db, 'sessions', sessionId, 'nominations'));
  const nominations = nominationsSnap.docs.map((d) => d.data()).filter(isNominationDoc);

  const outcome = narrowCore(nominations, session.config?.ballotCap ?? 6);

  if (outcome.mode === 'auto') {
    await updateDoc(sessionRef, settleBallot(outcome.ballot));
  } else {
    await updateDoc(sessionRef, {
      proposedBallot: outcome.proposedBallot,
      ballotConfirmPending: true,
    });
  }
}

/**
 * Confirm a curated ballot (after narrowing proposed more options than the
 * cap) and open voting.
 */
export async function confirmBallot(sessionId: string, ballot: BallotOption[]): Promise<void> {
  const db = getClientDb();
  const sessionRef = doc(db, 'sessions', sessionId);
  const sessionSnap = await getDocFromServer(sessionRef);
  if (!sessionSnap.exists()) {
    throw new Error('Session not found.');
  }
  const session = sessionSnap.data() as SessionDoc;
  if (!session.ballotConfirmPending) {
    throw new Error('Session does not have a pending ballot to confirm.');
  }
  if (!Array.isArray(ballot) || ballot.length === 0) {
    throw new Error('ballot must be a non-empty array.');
  }
  const ballotCap = session.config?.ballotCap ?? 6;
  if (ballot.length > ballotCap) {
    throw new Error(`ballot may not exceed ${ballotCap} items.`);
  }
  if (!ballot.every(isValidBallotOption)) {
    throw new Error('Each ballot item must have id, name, and nominationCount.');
  }

  await updateDoc(sessionRef, {
    ...settleBallot(ballot),
    ballotConfirmPending: false,
  });
}

/**
 * Close voting: aggregate submitted ballots with AHP and write the result.
 * The final write runs in a transaction that re-checks the session is still
 * in 'voting' — this guards against a double-click on "Tabulate results" or
 * a concurrent phase change writing two conflicting results.
 */
export async function tabulateResults(sessionId: string): Promise<void> {
  const db = getClientDb();
  const sessionRef = doc(db, 'sessions', sessionId);
  const sessionSnap = await getDocFromServer(sessionRef);
  if (!sessionSnap.exists()) {
    throw new Error('Session not found.');
  }
  const session = sessionSnap.data() as SessionDoc;
  if (session.status !== 'voting') {
    throw new Error(`Session is not in voting status (current: ${session.status}).`);
  }

  const ballot = session.ballot ?? [];
  const optionIds = ballot.map((o) => o.id);

  // Empty-ballot guard — nothing to rank, close the session without a result
  if (ballot.length === 0) {
    await updateIfVoting(db, sessionRef, {
      status: 'closed',
      result: [],
      phaseChangedAt: serverTimestamp(),
    });
    return;
  }

  // Sessions opened before one-option ballots skipped voting can still land here
  if (ballot.length === 1) {
    await updateIfVoting(db, sessionRef, singleOptionResult(ballot[0]));
    return;
  }

  // Read all submitted ballots
  const ballotsSnap = await getDocsFromServer(collection(db, 'sessions', sessionId, 'ballots'));
  const voterResults = ballotsSnap.docs.map((d) => {
    const data = d.data() as BallotDoc;
    return processVoterBallot(optionIds, sanitizeJudgments(data.judgments));
  });

  // Aggregate with AHP weighted geometric mean
  const priorityScores = aggregateGroup(optionIds, voterResults);
  const { result, tieBreakMethod } = tabulateCore(ballot, priorityScores);

  await updateIfVoting(db, sessionRef, {
    status: 'results',
    result,
    voterCount: voterResults.length,
    ...(tieBreakMethod ? { tieBreakMethod } : {}),
    phaseChangedAt: serverTimestamp(),
  });
}
