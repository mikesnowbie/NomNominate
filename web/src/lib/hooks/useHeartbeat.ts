import { useEffect } from 'react';
import { doc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { getClientDb } from '@/lib/firebase';

const AWAY_THRESHOLD_MS = 300_000;

/** A participant is "away?" when their last heartbeat is older than 5 minutes. */
export function isAway(lastSeen?: { toMillis: () => number }): boolean {
  return lastSeen ? Date.now() - lastSeen.toMillis() > AWAY_THRESHOLD_MS : false;
}

export function useHeartbeat(sessionId: string, participantId: string | undefined, enabled: boolean): void {
  useEffect(() => {
    if (!enabled || !participantId) return;
    const db = getClientDb();
    const interval = setInterval(() => {
      updateDoc(doc(db, 'sessions', sessionId, 'participants', participantId), {
        lastSeen: serverTimestamp(),
      }).catch(() => {});
    }, 60_000);
    return () => clearInterval(interval);
  }, [enabled, participantId, sessionId]);
}
