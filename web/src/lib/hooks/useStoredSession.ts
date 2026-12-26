import { useMemo } from 'react';
import { getStoredSession, type StoredSession } from '@/lib/storage';

/**
 * The stored session for this route, read during render so the first paint
 * already has it. Memoized because each read parses a new object, which would
 * re-run every effect that depends on it.
 */
export function useStoredSession(sessionId: string): StoredSession | null {
  return useMemo(() => getStoredSession(sessionId), [sessionId]);
}
