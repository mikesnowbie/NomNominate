import { describe, expect, it } from 'vitest';
import { countSession, MAX_SESSIONS_PER_DAY, SessionLimitError } from './sessions';

const DAY = 24 * 60 * 60 * 1000;
const START = Date.UTC(2026, 0, 1, 18);

describe('countSession', () => {
  it('starts a new day for a first session', () => {
    expect(countSession(null, START)).toEqual({ startMs: null, count: 1 });
  });

  it('adds to the current day', () => {
    expect(countSession({ startMs: START, count: 3 }, START + DAY - 1)).toEqual({ startMs: START, count: 4 });
  });

  it('allows the last session of the day, then says when the next one can start', () => {
    const almost = { startMs: START, count: MAX_SESSIONS_PER_DAY - 1 };
    expect(countSession(almost, START).count).toBe(MAX_SESSIONS_PER_DAY);
    try {
      countSession({ startMs: START, count: MAX_SESSIONS_PER_DAY }, START + 1);
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(SessionLimitError);
      expect((err as SessionLimitError).retryAt).toEqual(new Date(START + DAY));
    }
  });

  it('starts a new day once 24 hours have passed', () => {
    const used = { startMs: START, count: MAX_SESSIONS_PER_DAY };
    expect(countSession(used, START + DAY)).toEqual({ startMs: null, count: 1 });
  });
});
