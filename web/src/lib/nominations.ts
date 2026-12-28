/**
 * Firestore helpers for the nomination phase.
 */

import {
  doc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { getClientDb } from '@/lib/firebase';

// ---------------------------------------------------------------------------
// Normalize a nomination text for de-duplication
// ---------------------------------------------------------------------------

export function normalizeKey(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface NominationInput {
  text: string;
  emoji?: string;
  source: 'seed' | 'freeText';
}

/** Per person, per session. Enforced by firestore.rules. Keep the two in step. */
export const MAX_NOMINATIONS = 20;

// ---------------------------------------------------------------------------
// Write nominations + mark participant as submitted
// ---------------------------------------------------------------------------

export async function submitNominations(
  sessionId: string,
  participantId: string,
  nominations: NominationInput[]
): Promise<void> {
  const db = getClientDb();

  // All or nothing, so a failed attempt can simply be retried.
  const batch = writeBatch(db);
  nominations.forEach((nom, i) => {
    const data: Record<string, unknown> = {
      text: nom.text,
      normalizedKey: normalizeKey(nom.text),
      source: nom.source,
      submittedBy: [participantId],
      createdAt: serverTimestamp(),
    };
    if (nom.emoji) {
      data.emoji = nom.emoji;
    }
    // The numbered ID is what limits how many nominations each person can add.
    batch.set(doc(db, 'sessions', sessionId, 'nominations', `${participantId}_${i}`), data);
  });
  batch.update(doc(db, 'sessions', sessionId, 'participants', participantId), {
    nominationsSubmitted: true,
  });
  await batch.commit();
}
