/**
 * Wrapper-level tests for the Firestore-touching orchestration functions.
 * firebase/firestore is mocked so these assert the exact guard behavior and
 * write payloads without emulators.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  getDocFromServer: vi.fn(),
  getDocsFromServer: vi.fn(),
  updateDoc: vi.fn(),
  runTransaction: vi.fn(),
}));

vi.mock('firebase/firestore', () => ({
  doc: vi.fn(() => 'session-ref'),
  collection: vi.fn(() => 'coll-ref'),
  getDocFromServer: mocks.getDocFromServer,
  getDocsFromServer: mocks.getDocsFromServer,
  updateDoc: mocks.updateDoc,
  runTransaction: mocks.runTransaction,
  serverTimestamp: vi.fn(() => 'TS'),
}));

vi.mock('@/lib/firebase', () => ({ getClientDb: vi.fn(() => 'db') }));

import { narrowBallot, confirmBallot, tabulateResults } from './orchestration';

function sessionSnap(data: Record<string, unknown> | null) {
  return { exists: () => data !== null, data: () => data };
}

function docsSnap(datas: Record<string, unknown>[]) {
  return { docs: datas.map((d) => ({ data: () => d })) };
}

/** runTransaction mock whose transaction re-reads the given session data. */
function transactionSeeing(data: Record<string, unknown>) {
  const update = vi.fn();
  mocks.runTransaction.mockImplementation(async (_db, fn) =>
    fn({ get: async () => sessionSnap(data), update })
  );
  return update;
}

const OPTION = { id: 'a', name: 'Tacos', emoji: '🌮', nominationCount: 2 };

beforeEach(() => {
  vi.clearAllMocks();
});

describe('confirmBallot guards', () => {
  it('throws when the session does not exist', async () => {
    mocks.getDocFromServer.mockResolvedValue(sessionSnap(null));
    await expect(confirmBallot('s1', [OPTION])).rejects.toThrow('Session not found.');
    expect(mocks.updateDoc).not.toHaveBeenCalled();
  });

  it('throws when no ballot confirmation is pending', async () => {
    mocks.getDocFromServer.mockResolvedValue(sessionSnap({ ballotConfirmPending: false }));
    await expect(confirmBallot('s1', [OPTION])).rejects.toThrow('pending ballot');
  });

  it('throws on an empty ballot', async () => {
    mocks.getDocFromServer.mockResolvedValue(sessionSnap({ ballotConfirmPending: true }));
    await expect(confirmBallot('s1', [])).rejects.toThrow('non-empty');
  });

  it('throws when the ballot exceeds the cap', async () => {
    mocks.getDocFromServer.mockResolvedValue(
      sessionSnap({ ballotConfirmPending: true, config: { ballotCap: 2 } })
    );
    const three = [1, 2, 3].map((i) => ({ ...OPTION, id: `o${i}` }));
    await expect(confirmBallot('s1', three)).rejects.toThrow('may not exceed 2');
  });

  it('throws on a malformed ballot item', async () => {
    mocks.getDocFromServer.mockResolvedValue(sessionSnap({ ballotConfirmPending: true }));
    const bad = [{ id: 'a', name: '', nominationCount: 1 }];
    await expect(confirmBallot('s1', bad as never)).rejects.toThrow('must have id, name');
  });

  it('writes ballot + voting status when valid', async () => {
    mocks.getDocFromServer.mockResolvedValue(sessionSnap({ ballotConfirmPending: true }));
    const two = [OPTION, { ...OPTION, id: 'b', name: 'Pizza' }];
    await confirmBallot('s1', two);
    expect(mocks.updateDoc).toHaveBeenCalledWith('session-ref', {
      ballot: two,
      ballotConfirmPending: false,
      status: 'voting',
      phaseChangedAt: 'TS',
    });
  });
});

describe('tabulateResults edge paths', () => {
  it('closes the session with an empty result for an empty ballot', async () => {
    mocks.getDocFromServer.mockResolvedValue(sessionSnap({ status: 'voting', ballot: [] }));
    const update = transactionSeeing({ status: 'voting' });
    await tabulateResults('s1');
    expect(update).toHaveBeenCalledWith('session-ref', {
      status: 'closed',
      result: [],
      phaseChangedAt: 'TS',
    });
  });

  it('short-circuits a single-option ballot with score 1.0 and a playful note', async () => {
    mocks.getDocFromServer.mockResolvedValue(
      sessionSnap({ status: 'voting', ballot: [OPTION] })
    );
    const update = transactionSeeing({ status: 'voting' });
    await tabulateResults('s1');
    expect(update).toHaveBeenCalledWith('session-ref', {
      status: 'results',
      result: [{ ...OPTION, score: 1.0 }],
      voterCount: 0,
      notes: 'Only one option. Easy choice!',
      phaseChangedAt: 'TS',
    });
  });

  it('throws when the session is not in voting status', async () => {
    mocks.getDocFromServer.mockResolvedValue(sessionSnap({ status: 'results' }));
    await expect(tabulateResults('s1')).rejects.toThrow('not in voting status');
  });

  it('aborts without writing when status changes during tabulation', async () => {
    mocks.getDocFromServer.mockResolvedValue(sessionSnap({ status: 'voting', ballot: [] }));
    const update = transactionSeeing({ status: 'results' });
    await expect(tabulateResults('s1')).rejects.toThrow('status changed during tabulation');
    expect(update).not.toHaveBeenCalled();
  });

  it('sanitizes non-finite forged judgments so scores stay finite', async () => {
    const ballot = [
      { id: 'a', name: 'Tacos', nominationCount: 1 },
      { id: 'b', name: 'Pizza', nominationCount: 1 },
    ];
    mocks.getDocFromServer.mockResolvedValue(sessionSnap({ status: 'voting', ballot }));
    mocks.getDocsFromServer.mockResolvedValue(
      docsSnap([
        { judgments: { a__b: NaN } },
        { judgments: { a__b: Infinity } },
        { judgments: 'not-an-object' },
      ])
    );
    const update = transactionSeeing({ status: 'voting' });
    await tabulateResults('s1');
    const payload = update.mock.calls[0][1] as { result: { score: number }[]; voterCount: number };
    expect(payload.voterCount).toBe(3);
    for (const option of payload.result) {
      expect(Number.isFinite(option.score)).toBe(true);
    }
  });
});

describe('one-option ballots skip voting', () => {
  const settled = {
    status: 'results',
    voterCount: 0,
    notes: 'Only one option. Easy choice!',
    phaseChangedAt: 'TS',
  };

  it('goes straight to the result when nominations narrow to one', async () => {
    mocks.getDocFromServer.mockResolvedValue(sessionSnap({ status: 'nominating' }));
    mocks.getDocsFromServer.mockResolvedValue(
      docsSnap([
        { text: 'Tacos', normalizedKey: 'tacos', submittedBy: ['p1'] },
        { text: 'Tacos', normalizedKey: 'tacos', submittedBy: ['p2'] },
      ])
    );
    await narrowBallot('s1');
    const option = { id: expect.any(String), name: 'Tacos', nominationCount: 2 };
    expect(mocks.updateDoc).toHaveBeenCalledWith('session-ref', {
      ...settled,
      ballot: [option],
      result: [{ ...option, score: 1 }],
    });
  });

  it('goes straight to the result when the host confirms one', async () => {
    mocks.getDocFromServer.mockResolvedValue(sessionSnap({ ballotConfirmPending: true }));
    await confirmBallot('s1', [OPTION]);
    expect(mocks.updateDoc).toHaveBeenCalledWith('session-ref', {
      ...settled,
      ballot: [OPTION],
      result: [{ ...OPTION, score: 1 }],
      ballotConfirmPending: false,
    });
  });
});

describe('narrowBallot malformed-nomination hardening', () => {
  it('filters poison nomination docs instead of crashing', async () => {
    mocks.getDocFromServer.mockResolvedValue(
      sessionSnap({ status: 'nominating', config: { ballotCap: 6 } })
    );
    mocks.getDocsFromServer.mockResolvedValue(
      docsSnap([
        { text: 'Tacos', normalizedKey: 'tacos', submittedBy: ['p1'] },
        { text: 'Ramen', normalizedKey: 'ramen', submittedBy: ['p2'] },
        { foo: 1 },
        { text: 'Pizza', normalizedKey: 'pizza', submittedBy: 'not-an-array' },
        { text: 'Sushi', normalizedKey: 'sushi', submittedBy: ['p2'], emoji: 7 },
      ])
    );
    await narrowBallot('s1');
    expect(mocks.updateDoc).toHaveBeenCalledTimes(1);
    const payload = mocks.updateDoc.mock.calls[0][1] as { ballot: { name: string }[]; status: string };
    expect(payload.status).toBe('voting');
    expect(payload.ballot.map((o) => o.name)).toEqual(['Ramen', 'Tacos']);
  });

  it('throws when the session is not in nominating status', async () => {
    mocks.getDocFromServer.mockResolvedValue(sessionSnap({ status: 'voting' }));
    await expect(narrowBallot('s1')).rejects.toThrow('not in nominating status');
  });
});
