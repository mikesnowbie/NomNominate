import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  doc,
  collection,
  onSnapshot,
  getDoc,
} from 'firebase/firestore';
import { getClientDb } from '@/lib/firebase';
import { narrowBallot } from '@/lib/orchestration';
import { MAX_NOMINATIONS, submitNominations, type NominationInput } from '@/lib/nominations';
import { useHeartbeat, isAway } from '@/lib/hooks/useHeartbeat';
import { useStoredSession } from '@/lib/hooks/useStoredSession';
import { clearStoredSession } from '@/lib/storage';
import HostBar from '@/components/HostBar';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface StandardOption {
  id: string;
  name: string;
  emoji?: string;
}

interface SessionData {
  status: 'nominating' | 'voting' | 'results' | 'closed';
  seedOptions: StandardOption[];
  ballotConfirmPending: boolean;
  creatorUid: string;
}

interface ParticipantData {
  nickname: string;
  nominationsSubmitted: boolean;
  lastSeen?: { toMillis: () => number };
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const MAX_FREE_TEXT = 3;

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function Nominate() {
  const params = useParams<{ sessionId: string }>();
  const sessionId = params.sessionId ?? '';
  const navigate = useNavigate();

  const storedSession = useStoredSession(sessionId);

  const [session, setSession] = useState<SessionData | null>(null);
  const [participants, setParticipants] = useState<Map<string, ParticipantData>>(new Map());

  const [selectedSeeds, setSelectedSeeds] = useState<Set<string>>(new Set());
  const [freeTexts, setFreeTexts] = useState<[string, string, string]>(['', '', '']);
  const [freeEmojis, setFreeEmojis] = useState<[string, string, string]>(['', '', '']);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [advancing, setAdvancing] = useState(false);
  const [advanceError, setAdvanceError] = useState<string | null>(null);
  const [nudged, setNudged] = useState<Record<string, boolean>>({});

  const redirectedRef = useRef(false);

  // ---------------------------------------------------------------------------
  // 1. Send anyone without a stored session to the join page
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (!storedSession) navigate(`/s/${sessionId}`, { replace: true });
  }, [storedSession, sessionId, navigate]);

  // ---------------------------------------------------------------------------
  // 2. Verify participant doc exists
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (!storedSession) return;
    const db = getClientDb();
    getDoc(doc(db, 'sessions', sessionId, 'participants', storedSession.participantId))
      .then((snap) => {
        if (!snap.exists()) {
          clearStoredSession(sessionId);
          navigate(`/s/${sessionId}`, { replace: true });
        }
      })
      .catch(() => {});
  }, [storedSession, sessionId, navigate]);

  useHeartbeat(sessionId, storedSession?.participantId, !!storedSession);

  // ---------------------------------------------------------------------------
  // 3. Subscribe to session + participants
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (!storedSession) return;
    const db = getClientDb();

    const unsubSession = onSnapshot(doc(db, 'sessions', sessionId), (snap) => {
      if (!snap.exists()) return;
      setSession(snap.data() as SessionData);
    });

    const unsubParticipants = onSnapshot(
      collection(db, 'sessions', sessionId, 'participants'),
      (snap) => {
        const map = new Map<string, ParticipantData>();
        snap.docs.forEach((d) => map.set(d.id, d.data() as ParticipantData));
        setParticipants(map);
      }
    );

    return () => {
      unsubSession();
      unsubParticipants();
    };
  }, [storedSession, sessionId]);

  // ---------------------------------------------------------------------------
  // 4. Phase routing
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (!session || redirectedRef.current) return;
    if (session.status === 'voting') {
      redirectedRef.current = true;
      navigate(`/s/${sessionId}/vote`, { replace: true });
    } else if (session.status === 'results') {
      redirectedRef.current = true;
      navigate(`/s/${sessionId}/result`, { replace: true });
    }
  }, [session, sessionId, navigate]);

  // ---------------------------------------------------------------------------
  // Derived state
  // ---------------------------------------------------------------------------
  const myParticipant = storedSession ? participants.get(storedSession.participantId) : undefined;
  // The local copy updates before the save finishes, so wait for the save too.
  const hasSubmitted = myParticipant?.nominationsSubmitted === true && !submitting;
  const totalParticipants = participants.size;
  const submittedCount = Array.from(participants.values()).filter((p) => p.nominationsSubmitted).length;
  const nominationCount = selectedSeeds.size + freeTexts.filter((t) => t.trim()).length;
  const tooMany = nominationCount > MAX_NOMINATIONS;
  const canSubmit = nominationCount > 0 && !tooMany && !submitting;
  const isCreator = storedSession?.participantId === session?.creatorUid;

  // ---------------------------------------------------------------------------
  // Handlers
  // ---------------------------------------------------------------------------
  function toggleSeed(seedId: string) {
    setSelectedSeeds((prev) => {
      const next = new Set(prev);
      if (next.has(seedId)) next.delete(seedId);
      else next.add(seedId);
      return next;
    });
  }

  function updateFreeText(index: number, value: string) {
    setFreeTexts((prev) => {
      const next: [string, string, string] = [...prev] as [string, string, string];
      next[index] = value;
      return next;
    });
  }

  function updateFreeEmoji(index: number, value: string) {
    setFreeEmojis((prev) => {
      const next: [string, string, string] = [...prev] as [string, string, string];
      next[index] = value.slice(0, 2);
      return next;
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!storedSession || !session) return;

    setSubmitting(true);
    setSubmitError(null);

    try {
      const nominations: NominationInput[] = [];

      for (const seedId of selectedSeeds) {
        const seed = session.seedOptions.find((s) => s.id === seedId);
        if (seed) {
          nominations.push({ text: seed.name, emoji: seed.emoji, source: 'seed' });
        }
      }

      for (let i = 0; i < MAX_FREE_TEXT; i++) {
        const text = freeTexts[i].trim();
        if (text) {
          const nom: NominationInput = { text, source: 'freeText' };
          const emoji = freeEmojis[i].trim();
          if (emoji) nom.emoji = emoji;
          nominations.push(nom);
        }
      }

      await submitNominations(sessionId, storedSession.participantId, nominations);
    } catch (err) {
      console.error('Submission failed', err);
      setSubmitError('Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleNudge(participantId: string) {
    setNudged((prev) => ({ ...prev, [participantId]: true }));
  }

  async function handleAdvanceToVoting() {
    if (advancing) return;
    setAdvancing(true);
    setAdvanceError(null);
    try {
      await narrowBallot(sessionId);
    } catch (err) {
      console.error('Failed to advance to voting', err);
      setAdvanceError('Could not start voting. Please try again.');
    } finally {
      setAdvancing(false);
    }
  }

  // ---------------------------------------------------------------------------
  // Loading / closed states
  // ---------------------------------------------------------------------------
  if (!storedSession) {
    return (
      <main className="p-8">
        <p className="text-brand-muted">Loading…</p>
      </main>
    );
  }

  if (!session) {
    return (
      <main className="p-8">
        <p className="text-brand-muted">Connecting…</p>
      </main>
    );
  }

  if (session.status === 'closed') {
    return (
      <main className="max-w-lg mx-auto px-6 py-8">
        <h1 className="text-2xl font-bold mb-2">NomNomination Closed</h1>
        <p className="text-brand-muted">This NomNomination is closed.</p>
      </main>
    );
  }

  // ---------------------------------------------------------------------------
  // Waiting screen
  // ---------------------------------------------------------------------------
  if (hasSubmitted) {
    const progressPct = totalParticipants > 0 ? (submittedCount / totalParticipants) * 100 : 0;

    return (
      <div>
        {isCreator && session && (
          <HostBar
            sessionId={sessionId}
            phase="nominating"
            submittedCount={submittedCount}
            totalCount={totalParticipants}
            ballotConfirmPending={session.ballotConfirmPending}
            canAdvance={submittedCount >= 1}
            onAdvanceToVoting={handleAdvanceToVoting}
            advancing={advancing}
          />
        )}
        {advanceError && (
          <p className="text-center text-sm text-red-600 py-2">{advanceError}</p>
        )}
        <main className="max-w-lg mx-auto px-6 py-8">
          <h1 className="text-2xl font-bold mb-2">You&rsquo;re in! 🎉</h1>
          <p className="text-brand-muted mb-6">Waiting for others to nominate…</p>

          {session.ballotConfirmPending ? (
            <p className="p-4 bg-brand-warm border border-orange-200 rounded-xl text-orange-900 mb-6">
              🧑‍🍳 The chef is finalizing the menu… hang tight!
            </p>
          ) : (
            <div className="mb-6">
              <div className="flex justify-between text-sm text-brand-muted mb-1">
                <span>Nominations received</span>
                <span>{submittedCount} of {totalParticipants}</span>
              </div>
              <div className="h-2.5 bg-brand-border rounded-full overflow-hidden">
                <div
                  className="h-full bg-brand-orange rounded-full transition-[width] duration-[400ms]"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}

          <h2 className="text-base font-semibold mb-3">Participants</h2>
          <ul className="flex flex-col gap-2 p-0 m-0 list-none">
            {Array.from(participants.entries()).map(([pid, p]) => {
              const away = isAway(p.lastSeen);
              return (
                <li
                  key={pid}
                  className="flex items-center justify-between px-3 py-2 bg-gray-50 rounded-lg border border-brand-border"
                >
                  <span>
                    <span className={p.nominationsSubmitted ? 'font-semibold' : 'font-normal'}>
                      {p.nominationsSubmitted ? '✓ ' : ''}{p.nickname}
                    </span>
                    {pid === storedSession.participantId && (
                      <span className="text-gray-400 text-xs"> (you)</span>
                    )}
                    {away && pid !== storedSession.participantId && (
                      <span className="text-gray-400 text-xs italic"> (away?)</span>
                    )}
                  </span>
                  {!p.nominationsSubmitted && pid !== storedSession.participantId && (
                    <span>
                      {nudged[pid] ? (
                        <span className="text-xs text-brand-orange">🍕 Poke sent!</span>
                      ) : (
                        <button
                          onClick={() => handleNudge(pid)}
                          className="text-xs px-2 py-1 rounded-sm border border-brand-border bg-white cursor-pointer hover:bg-gray-50"
                        >
                          Nudge
                        </button>
                      )}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </main>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // Nomination form
  // ---------------------------------------------------------------------------
  return (
    <div>
      {isCreator && session && (
        <HostBar
          sessionId={sessionId}
          phase="nominating"
          submittedCount={submittedCount}
          totalCount={totalParticipants}
          ballotConfirmPending={session.ballotConfirmPending}
          canAdvance={submittedCount >= 1}
          onAdvanceToVoting={handleAdvanceToVoting}
          advancing={advancing}
        />
      )}
      {advanceError && (
        <p className="text-center text-sm text-red-600 py-2">{advanceError}</p>
      )}
      <main className="max-w-xl mx-auto px-6 py-8">
        <h1 className="text-2xl font-bold mb-1">Nominate</h1>
        <p className="text-brand-muted mb-7">
          Hi {storedSession.nickname}! Pick from the list below and/or add your own suggestions.
        </p>

        <form onSubmit={handleSubmit} className="flex flex-col gap-8">
          {session.seedOptions.length > 0 && (
            <section>
              <h2 className="text-base font-semibold mb-3">Suggested options</h2>
              <div className="flex flex-wrap gap-2">
                {session.seedOptions.map((seed) => {
                  const selected = selectedSeeds.has(seed.id);
                  return (
                    <button
                      key={seed.id}
                      type="button"
                      onClick={() => toggleSeed(seed.id)}
                      className={`px-4 py-1.5 rounded-full text-sm cursor-pointer transition-all border-2 ${
                        selected
                          ? 'border-brand-orange bg-brand-warm text-orange-700 font-semibold'
                          : 'border-brand-border bg-white text-gray-700 font-normal'
                      }`}
                    >
                      {seed.emoji ?? '🍽️'} {seed.name}
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          <section>
            <h2 className="text-base font-semibold mb-3">Your suggestions</h2>
            <div className="flex flex-col gap-3">
              {([0, 1, 2] as const).map((i) => (
                <div key={i} className="flex gap-2 items-center">
                  <input
                    type="text"
                    value={freeEmojis[i]}
                    onChange={(e) => updateFreeEmoji(i, e.target.value)}
                    placeholder="🍕"
                    maxLength={2}
                    className="w-12 px-1 py-2 text-xl rounded-lg border border-brand-border text-center shrink-0 bg-white focus:outline-hidden focus:ring-2 focus:ring-brand-orange"
                  />
                  <div className="flex-1">
                    <label
                      htmlFor={`free-text-${i}`}
                      className="block text-xs text-brand-muted mb-0.5"
                    >
                      Your suggestion #{i + 1}
                    </label>
                    <input
                      id={`free-text-${i}`}
                      type="text"
                      value={freeTexts[i]}
                      onChange={(e) => updateFreeText(i, e.target.value)}
                      placeholder="e.g. Tony's Pizza"
                      className="w-full px-3 py-2 text-base rounded-lg border border-brand-border bg-white focus:outline-hidden focus:ring-2 focus:ring-brand-orange"
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          {tooMany && (
            <p className="text-red-600 text-sm">
              You can nominate up to {MAX_NOMINATIONS} places. Remove {nominationCount - MAX_NOMINATIONS} to continue.
            </p>
          )}
          {submitError && <p className="text-red-600 text-sm">{submitError}</p>}

          <button
            type="submit"
            disabled={!canSubmit}
            className={`w-full py-3 rounded-xl font-bold text-white transition-colors ${
              !canSubmit
                ? 'bg-gray-300 cursor-not-allowed'
                : 'bg-brand-orange hover:bg-orange-600 cursor-pointer'
            }`}
          >
            {submitting ? 'Submitting…' : 'Submit nominations'}
          </button>
        </form>
      </main>
    </div>
  );
}
