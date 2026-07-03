/**
 * Firestore helpers for sessions.
 * All functions are pure utilities — no React, no hooks.
 */

import {
  doc,
  collection,
  getDoc,
  setDoc,
  serverTimestamp,
  type Firestore,
} from 'firebase/firestore';
import { getClientDb } from '@/lib/firebase';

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

interface StandardOption {
  id: string;
  name: string;
  emoji?: string;
  addedAt: unknown; // Firestore Timestamp or null
}

interface UserDoc {
  standardOptions?: StandardOption[];
}

// ---------------------------------------------------------------------------
// Session creation
// ---------------------------------------------------------------------------

/**
 * Create a new session document in Firestore.
 * Snapshots the creator's current standardOptions from users/{uid} as seedOptions.
 * Returns the sessionId.
 */
export async function createSession(creatorUid: string, creatorNickname: string): Promise<string> {
  const db = getClientDb();
  const sessionId = generateSessionId();

  // Read creator's standard options to snapshot as seed options
  const userSnap = await getDoc(doc(db, 'users', creatorUid));
  const userData = userSnap.exists() ? (userSnap.data() as UserDoc) : null;
  const seedOptions: StandardOption[] = userData?.standardOptions ?? [];

  await setDoc(sessionRef(db, sessionId), {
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

  // Create participant doc for the creator
  await setDoc(
    doc(db, 'sessions', sessionId, 'participants', creatorUid),
    {
      nickname: creatorNickname,
      nicknameLower: creatorNickname.toLowerCase(),
      joinedAt: serverTimestamp(),
      lastSeen: serverTimestamp(),
      nominationsSubmitted: false,
      votesSubmitted: false,
      isCreator: true,
    }
  );

  return sessionId;
}
