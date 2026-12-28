/**
 * Firestore helpers for sessions.
 * All functions are pure utilities — no React, no hooks.
 */

import {
  doc,
  collection,
  getDoc,
  runTransaction,
  serverTimestamp,
  type Timestamp,
  type Firestore,
} from 'firebase/firestore';
import { getClientDb } from '@/lib/firebase';
import type { StandardOption } from '@/lib/types';

// ---------------------------------------------------------------------------
// Path helpers
// ---------------------------------------------------------------------------

export const sessionRef = (db: Firestore, sessionId: string) =>
  doc(db, 'sessions', sessionId);

export const participantsRef = (db: Firestore, sessionId: string) =>
  collection(db, 'sessions', sessionId, 'participants');

// ---------------------------------------------------------------------------
// ID generation
// ---------------------------------------------------------------------------

/**
 * Generate a short, URL-safe, unguessable session ID (12 chars).
 * Uses crypto.randomUUID() and strips hyphens, taking a 12-char slice.
 */
export function generateSessionId(): string {
  return crypto.randomUUID().replace(/-/g, '').slice(0, 12);
}

// ---------------------------------------------------------------------------
// Types (subset of data model needed here)
// ---------------------------------------------------------------------------

interface UserDoc {
  standardOptions?: StandardOption[];
}

// ---------------------------------------------------------------------------
// Daily limit
// ---------------------------------------------------------------------------

/** Enforced by firestore.rules (hostLimits). Keep the two in step. */
export const MAX_SESSIONS_PER_DAY = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Thrown when a host has used up the day's sessions. */
export class SessionLimitError extends Error {
  readonly retryAt: Date;

  constructor(retryAt: Date) {
    super('Daily session limit reached');
    this.name = 'SessionLimitError';
    this.retryAt = retryAt;
  }
}

/**
 * The host's session count after starting one more. A null start means a new
 * day begins now. Throws SessionLimitError when the day's sessions are used up.
 */
export function countSession(
  previous: { startMs: number; count: number } | null,
  nowMs: number
): { startMs: number | null; count: number } {
  if (!previous || nowMs >= previous.startMs + DAY_MS) return { startMs: null, count: 1 };
  if (previous.count >= MAX_SESSIONS_PER_DAY) {
    throw new SessionLimitError(new Date(previous.startMs + DAY_MS));
  }
  return { startMs: previous.startMs, count: previous.count + 1 };
}

// ---------------------------------------------------------------------------
// Session creation
// ---------------------------------------------------------------------------

/**
 * Create a session, count it toward the host's daily limit, and add the host as
 * a participant, all in one transaction. Hosts in unlimitedHosts aren't counted.
 * Snapshots the creator's current standardOptions from users/{uid} as seedOptions.
 * Returns the sessionId, or throws SessionLimitError.
 */
export async function createSession(creatorUid: string, creatorNickname: string): Promise<string> {
  const db = getClientDb();
  const sessionId = generateSessionId();

  // Read creator's standard options to snapshot as seed options
  const userSnap = await getDoc(doc(db, 'users', creatorUid));
  const userData = userSnap.exists() ? (userSnap.data() as UserDoc) : null;
  const seedOptions: StandardOption[] = userData?.standardOptions ?? [];

  const limitRef = doc(db, 'hostLimits', creatorUid);
  await runTransaction(db, async (transaction) => {
    const unlimitedSnap = await transaction.get(doc(db, 'unlimitedHosts', creatorUid));
    if (!unlimitedSnap.exists()) {
      const limitSnap = await transaction.get(limitRef);
      const limit = limitSnap.exists()
        ? (limitSnap.data() as { windowStart: Timestamp; count: number })
        : null;
      const next = countSession(
        limit && { startMs: limit.windowStart.toMillis(), count: limit.count },
        Date.now()
      );

      transaction.set(limitRef, {
        windowStart: limit && next.startMs !== null ? limit.windowStart : serverTimestamp(),
        count: next.count,
        lastSessionId: sessionId,
      });
    }
    transaction.set(sessionRef(db, sessionId), {
      creatorUid,
      status: 'nominating',
      config: { ballotCap: 6 },
      seedOptions,
      ballotConfirmPending: false,
      proposedBallot: null,
      ballot: null,
      result: null,
      createdAt: serverTimestamp(),
      phaseChangedAt: serverTimestamp(),
    });
    transaction.set(doc(db, 'sessions', sessionId, 'participants', creatorUid), {
      nickname: creatorNickname,
      nicknameLower: creatorNickname.toLowerCase(),
      joinedAt: serverTimestamp(),
      lastSeen: serverTimestamp(),
      nominationsSubmitted: false,
      votesSubmitted: false,
      isCreator: true,
    });
  });

  return sessionId;
}
