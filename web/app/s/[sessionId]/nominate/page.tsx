'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import {
  doc,
  collection,
  onSnapshot,
  getDoc,
  updateDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { getClientDb, getClientFunctions } from '@/lib/firebase';
import { submitNominations, type NominationInput } from '@/lib/nominations';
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

interface StoredSession {
  sessionId: string;
  participantId: string;
  nickname: string;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const STORAGE_KEY_PREFIX = 'nomnominate_session_';
const MAX_FREE_TEXT = 3;

// ---------------------------------------------------------------------------
// Cloud Function caller
// ---------------------------------------------------------------------------

async function advanceToVoting(sessionId: string) {
  const fn = httpsCallable(getClientFunctions(), 'narrowBallot');
  await fn({ sessionId });
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function NominatePage() {
  const params = useParams<{ sessionId: string }>();
  const sessionId = params.sessionId;
  const router = useRouter();

  const [storedSession, setStoredSession] = useState<StoredSession | null>(null);
  const [initDone, setInitDone] = useState(false);

  const [session, setSession] = useState<SessionData | null>(null);
  const [participants, setParticipants] = useState<Map<string, ParticipantData>>(new Map());

  const [selectedSeeds, setSelectedSeeds] = useState<Set<string>>(new Set());
  const [freeTexts, setFreeTexts] = useState<[string, string, string]>(['', '', '']);
  const [freeEmojis, setFreeEmojis] = useState<[string, string, string]>(['', '', '']);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [advancing, setAdvancing] = useState(false);
  const [nudged, setNudged] = useState<Record<string, boolean>>({});

  const redirectedRef = useRef(false);

  // ---------------------------------------------------------------------------
  // 1. Restore from localStorage
  // ---------------------------------------------------------------------------
  useEffect(() => {
    try {
      const raw = localStorage.getItem(`${STORAGE_KEY_PREFIX}${sessionId}`);
      if (!raw) {
        router.replace(`/s/${sessionId}`);
        return;
      }
      const parsed: StoredSession = JSON.parse(raw);
      if (parsed.sessionId !== sessionId || !parsed.participantId) {
        router.replace(`/s/${sessionId}`);
        return;
      }
      setStoredSession(parsed);
    } catch {
      router.replace(`/s/${sessionId}`);
      return;
    }
    setInitDone(true);
  }, [sessionId, router]);

  // ---------------------------------------------------------------------------
  // 2. Verify participant doc exists
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (!initDone || !storedSession) return;
    const db = getClientDb();
    getDoc(doc(db, 'sessions', sessionId, 'participants', storedSession.participantId))
      .then((snap) => {
        if (!snap.exists()) {
          localStorage.removeItem(`${STORAGE_KEY_PREFIX}${sessionId}`);
          router.replace(`/s/${sessionId}`);
        }
      })
      .catch(() => {});
  }, [initDone, storedSession, sessionId, router]);

  // ---------------------------------------------------------------------------
  // Heartbeat: keep lastSeen fresh every 60 seconds
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (!initDone || !storedSession) return;
    const db = getClientDb();
    const pid = storedSession.participantId;
    const interval = setInterval(() => {
      updateDoc(doc(db, 'sessions', sessionId, 'participants', pid), {
        lastSeen: serverTimestamp(),
      }).catch(() => {});
    }, 60_000);
    return () => clearInterval(interval);
  }, [initDone, storedSession, sessionId]);

  // ---------------------------------------------------------------------------
  // 3. Subscribe to session + participants
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (!initDone || !storedSession) return;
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
  }, [initDone, storedSession, sessionId]);

  // ---------------------------------------------------------------------------
  // 4. Phase routing
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (!session || redirectedRef.current) return;
    if (session.status === 'voting') {
      redirectedRef.current = true;
      router.replace(`/s/${sessionId}/vote`);
    } else if (session.status === 'results') {
      redirectedRef.current = true;
      router.replace(`/s/${sessionId}/result`);
    }
  }, [session, sessionId, router]);

  // ---------------------------------------------------------------------------
  // Derived state
  // ---------------------------------------------------------------------------
  const myParticipant = storedSession ? participants.get(storedSession.participantId) : undefined;
  const hasSubmitted = myParticipant?.nominationsSubmitted === true;
  const totalParticipants = participants.size;
  const submittedCount = Array.from(participants.values()).filter((p) => p.nominationsSubmitted).length;
  const hasAnyNomination = selectedSeeds.size > 0 || freeTexts.some((t) => t.trim().length > 0);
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
      setSubmitting(false);
    }
  }

  function handleNudge(participantId: string) {
    setNudged((prev) => ({ ...prev, [participantId]: true }));
  }

  async function handleAdvanceToVoting() {
    if (advancing) return;
    setAdvancing(true);
    try {
      await advanceToVoting(sessionId);
    } catch (err) {
      console.error('Failed to advance to voting', err);
    } finally {
      setAdvancing(false);
    }
  }

  // ---------------------------------------------------------------------------
  // Loading / closed states
  // ---------------------------------------------------------------------------
  if (!initDone || !storedSession) {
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
              const isAway = p.lastSeen
                ? Date.now() - p.lastSeen.toMillis() > 300_000
                : false;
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
                    {isAway && pid !== storedSession.participantId && (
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
                          className="text-xs px-2 py-1 rounded border border-brand-border bg-white cursor-pointer hover:bg-gray-50"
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
                    className="w-12 px-1 py-2 text-xl rounded-lg border border-brand-border text-center flex-shrink-0 focus:outline-none focus:ring-2 focus:ring-brand-orange"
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
                      className="w-full px-3 py-2 text-base rounded-lg border border-brand-border focus:outline-none focus:ring-2 focus:ring-brand-orange"
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          {submitError && <p className="text-red-600 text-sm">{submitError}</p>}

          <button
            type="submit"
            disabled={!hasAnyNomination || submitting}
            className={`w-full py-3 rounded-xl font-bold text-white transition-colors ${
              !hasAnyNomination || submitting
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
