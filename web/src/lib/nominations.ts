/**
 * Firestore helpers for the nomination phase.
 */

import {
  doc,
  setDoc,
  updateDoc,
  serverTimestamp,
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

// ---------------------------------------------------------------------------
// Write nominations + mark participant as submitted
// ---------------------------------------------------------------------------

export async function submitNominations(
  sessionId: string,
  participantId: string,
  nominations: NominationInput[]
): Promise<void> {
  const db = getClientDb();

  // Write each nomination as a separate doc
  const writes = nominations.map((nom) => {
    const nominationId = crypto.randomUUID();
    const nominationDoc = doc(db, 'sessions', sessionId, 'nominations', nominationId);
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
    return setDoc(nominationDoc, data);
  });

  await Promise.all(writes);

  // Mark participant as submitted
  await updateDoc(
    doc(db, 'sessions', sessionId, 'participants', participantId),
    { nominationsSubmitted: true }
  );
}
