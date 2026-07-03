/**
 * Client-side session orchestration.
 *
 * These replace the former Cloud Functions (narrowBallot, confirmBallot,
 * tabulateResults). They run in the creator's browser and are authorized by
 * the Firestore security rules (creator-only session updates).
 */

import type { BallotOption } from '@/lib/types';

// TODO(U3): port logic from functions/src/*.ts
export async function narrowBallot(_sessionId: string): Promise<void> {
  throw new Error('narrowBallot not yet implemented (U3)');
}

export async function confirmBallot(_sessionId: string, _ballot: BallotOption[]): Promise<void> {
  throw new Error('confirmBallot not yet implemented (U3)');
}

export async function tabulateResults(_sessionId: string): Promise<void> {
  throw new Error('tabulateResults not yet implemented (U3)');
}
