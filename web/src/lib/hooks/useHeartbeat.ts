import { useEffect } from 'react';
import { doc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { getClientDb } from '@/lib/firebase';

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
