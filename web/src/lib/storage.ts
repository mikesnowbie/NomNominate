/**
 * localStorage envelope for a participant's session membership.
 * One shared implementation so the key format and shape can't drift
 * between the join/nominate/vote/result routes.
 */

export interface StoredSession {
  sessionId: string;
  participantId: string;
  nickname: string;
}

const STORAGE_KEY_PREFIX = 'nomnominate_session_';

export function storageKey(sessionId: string): string {
  return `${STORAGE_KEY_PREFIX}${sessionId}`;
}

/** Returns the stored session, or null when missing, malformed, or for a different session. */
export function getStoredSession(sessionId: string): StoredSession | null {
  try {
    const raw = localStorage.getItem(storageKey(sessionId));
    if (!raw) return null;
    const parsed: StoredSession = JSON.parse(raw);
    if (parsed.sessionId !== sessionId || !parsed.participantId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function setStoredSession(stored: StoredSession): void {
  localStorage.setItem(storageKey(stored.sessionId), JSON.stringify(stored));
}

export function clearStoredSession(sessionId: string): void {
  localStorage.removeItem(storageKey(sessionId));
}
