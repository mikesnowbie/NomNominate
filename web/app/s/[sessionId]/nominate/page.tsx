'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import {
  doc,
  collection,
  onSnapshot,
  getDoc,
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

  // Local auth/participant from localStorage
  const [storedSession, setStoredSession] = useState<StoredSession | null>(null);
  const [initDone, setInitDone] = useState(false);

  // Firestore live data
  const [session, setSession] = useState<SessionData | null>(null);
  const [participants, setParticipants] = useState<Map<string, ParticipantData>>(new Map());

  // Nomination form state
  const [selectedSeeds, setSelectedSeeds] = useState<Set<string>>(new Set());
  const [freeTexts, setFreeTexts] = useState<[string, string, string]>(['', '', '']);
  const [freeEmojis, setFreeEmojis] = useState<[string, string, string]>(['', '', '']);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Creator advance state
  const [advancing, setAdvancing] = useState(false);

  // Nudge state (local only — no real push yet)
  const [nudged, setNudged] = useState<Record<string, boolean>>({});

  // Track if we've already redirected to avoid double-redirect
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
  // 2. Verify participant doc exists in Firestore (guard against Firestore reset)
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
      .catch(() => {
        // If we can't verify, leave the user here — they'll see an error if Firestore
        // is unreachable, rather than bouncing them to the join page unnecessarily.
      });
  }, [initDone, storedSession, sessionId, router]);

  // ---------------------------------------------------------------------------
  // 3. Subscribe to session + participants
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (!initDone || !storedSession) return;
    const db = getClientDb();

    const unsubSession = onSnapshot(
      doc(db, 'sessions', sessionId),
      (snap) => {
        if (!snap.exists()) return;
        setSession(snap.data() as SessionData);
      }
    );

    const unsubParticipants = onSnapshot(
      collection(db, 'sessions', sessionId, 'participants'),
      (snap) => {
        const map = new Map<string, ParticipantData>();
        snap.docs.forEach((d) => {
          map.set(d.id, d.data() as ParticipantData);
        });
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
  const myParticipant = storedSession
    ? participants.get(storedSession.participantId)
    : undefined;

  const hasSubmitted = myParticipant?.nominationsSubmitted === true;

  const totalParticipants = participants.size;
  const submittedCount = Array.from(participants.values()).filter(
    (p) => p.nominationsSubmitted
  ).length;

  const hasAnyNomination =
    selectedSeeds.size > 0 || freeTexts.some((t) => t.trim().length > 0);

  const isCreator = storedSession?.participantId === session?.creatorUid;

  // ---------------------------------------------------------------------------
  // Handlers
  // ---------------------------------------------------------------------------
  function toggleSeed(seedId: string) {
    setSelectedSeeds((prev) => {
      const next = new Set(prev);
      if (next.has(seedId)) {
        next.delete(seedId);
      } else {
        next.add(seedId);
      }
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

      // Selected seeds
      for (const seedId of selectedSeeds) {
        const seed = session.seedOptions.find((s) => s.id === seedId);
        if (seed) {
          nominations.push({
            text: seed.name,
            emoji: seed.emoji,
            source: 'seed',
          });
        }
      }

      // Free-text entries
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
      // State will update via onSnapshot — hasSubmitted becomes true → shows waiting screen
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
  // Loading / closed states (no HostBar on these)
  // ---------------------------------------------------------------------------
  if (!initDone || !storedSession) {
    return (
      <main style={{ padding: '2rem' }}>
        <p>Loading…</p>
      </main>
    );
  }

  if (!session) {
    return (
      <main style={{ padding: '2rem' }}>
        <p>Connecting…</p>
      </main>
    );
  }

  if (session.status === 'closed') {
    return (
      <main style={{ padding: '2rem', maxWidth: '480px' }}>
        <h1>NomNomination Closed</h1>
        <p style={{ color: '#555' }}>This NomNomination is closed.</p>
      </main>
    );
  }

  // ---------------------------------------------------------------------------
  // Waiting screen
  // ---------------------------------------------------------------------------
  if (hasSubmitted) {
    const progressPct =
      totalParticipants > 0 ? (submittedCount / totalParticipants) * 100 : 0;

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
        <main style={{ padding: '2rem', maxWidth: '480px' }}>
          <h1 style={{ marginBottom: '0.5rem' }}>You&rsquo;re in! 🎉</h1>
          <p style={{ color: '#555', marginBottom: '1.5rem' }}>
            Waiting for others to nominate…
          </p>

          {session.ballotConfirmPending ? (
            <p
              style={{
                padding: '0.75rem 1rem',
                background: '#fff7ed',
                border: '1px solid #fed7aa',
                borderRadius: '8px',
                color: '#9a3412',
                marginBottom: '1.5rem',
              }}
            >
              🧑‍🍳 The chef is finalizing the menu… hang tight!
            </p>
          ) : (
            <div style={{ marginBottom: '1.5rem' }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  marginBottom: '0.4rem',
                  fontSize: '0.9rem',
                  color: '#555',
                }}
              >
                <span>Nominations received</span>
                <span>
                  {submittedCount} of {totalParticipants}
                </span>
              </div>
              <div
                style={{
                  height: '10px',
                  background: '#e5e7eb',
                  borderRadius: '999px',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    height: '100%',
                    width: `${progressPct}%`,
                    background: '#f97316',
                    borderRadius: '999px',
                    transition: 'width 0.4s ease',
                  }}
                />
              </div>
            </div>
          )}

          <h2 style={{ fontSize: '1rem', fontWeight: 600, marginBottom: '0.75rem' }}>
            Participants
          </h2>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            {Array.from(participants.entries()).map(([pid, p]) => (
              <li
                key={pid}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '0.5rem 0.75rem',
                  background: '#f9fafb',
                  borderRadius: '6px',
                  border: '1px solid #e5e7eb',
                }}
              >
                <span>
                  {p.nominationsSubmitted ? '✓ ' : ''}
                  <span style={{ fontWeight: p.nominationsSubmitted ? 600 : 400 }}>
                    {p.nickname}
                  </span>
                  {pid === storedSession.participantId && (
                    <span style={{ color: '#9ca3af', fontSize: '0.8rem' }}> (you)</span>
                  )}
                </span>
                {!p.nominationsSubmitted && pid !== storedSession.participantId && (
                  <span>
                    {nudged[pid] ? (
                      <span style={{ fontSize: '0.8rem', color: '#f97316' }}>🍕 Poke sent!</span>
                    ) : (
                      <button
                        onClick={() => handleNudge(pid)}
                        style={{
                          fontSize: '0.8rem',
                          padding: '0.25rem 0.6rem',
                          borderRadius: '4px',
                          border: '1px solid #d1d5db',
                          background: '#fff',
                          cursor: 'pointer',
                        }}
                      >
                        Nudge
                      </button>
                    )}
                  </span>
                )}
              </li>
            ))}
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
      <main style={{ padding: '2rem', maxWidth: '520px' }}>
        <h1 style={{ marginBottom: '0.25rem' }}>Nominate</h1>
        <p style={{ color: '#555', marginBottom: '1.75rem' }}>
          Hi {storedSession.nickname}! Pick from the list below and/or add your own suggestions.
        </p>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
          {/* Seed chips */}
          {session.seedOptions.length > 0 && (
            <section>
              <h2 style={{ fontSize: '1rem', fontWeight: 600, marginBottom: '0.75rem' }}>
                Suggested options
              </h2>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                {session.seedOptions.map((seed) => {
                  const selected = selectedSeeds.has(seed.id);
                  return (
                    <button
                      key={seed.id}
                      type="button"
                      onClick={() => toggleSeed(seed.id)}
                      style={{
                        padding: '0.45rem 0.9rem',
                        borderRadius: '999px',
                        border: selected ? '2px solid #f97316' : '2px solid #d1d5db',
                        background: selected ? '#fff7ed' : '#fff',
                        color: selected ? '#c2410c' : '#374151',
                        fontWeight: selected ? 600 : 400,
                        cursor: 'pointer',
                        fontSize: '0.95rem',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      {seed.emoji ?? '🍽️'} {seed.name}
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Free-text inputs */}
          <section>
            <h2 style={{ fontSize: '1rem', fontWeight: 600, marginBottom: '0.75rem' }}>
              Your suggestions
            </h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {([0, 1, 2] as const).map((i) => (
                <div key={i} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                  <input
                    type="text"
                    value={freeEmojis[i]}
                    onChange={(e) => updateFreeEmoji(i, e.target.value)}
                    placeholder="🍕"
                    maxLength={2}
                    style={{
                      width: '3rem',
                      padding: '0.6rem 0.4rem',
                      fontSize: '1.1rem',
                      borderRadius: '6px',
                      border: '1px solid #d1d5db',
                      textAlign: 'center',
                      flexShrink: 0,
                    }}
                  />
                  <div style={{ flex: 1 }}>
                    <label
                      htmlFor={`free-text-${i}`}
                      style={{
                        display: 'block',
                        fontSize: '0.8rem',
                        color: '#6b7280',
                        marginBottom: '0.2rem',
                      }}
                    >
                      Your suggestion #{i + 1}
                    </label>
                    <input
                      id={`free-text-${i}`}
                      type="text"
                      value={freeTexts[i]}
                      onChange={(e) => updateFreeText(i, e.target.value)}
                      placeholder="e.g. Tony's Pizza"
                      style={{
                        width: '100%',
                        padding: '0.6rem 0.75rem',
                        fontSize: '1rem',
                        borderRadius: '6px',
                        border: '1px solid #d1d5db',
                        boxSizing: 'border-box',
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          {submitError && (
            <p style={{ color: '#c00', margin: 0, fontSize: '0.9rem' }}>{submitError}</p>
          )}

          <button
            type="submit"
            disabled={!hasAnyNomination || submitting}
            style={{
              padding: '0.8rem',
              fontSize: '1rem',
              fontWeight: 600,
              borderRadius: '6px',
              border: 'none',
              background: !hasAnyNomination || submitting ? '#ccc' : '#f97316',
              color: '#fff',
              cursor: !hasAnyNomination || submitting ? 'not-allowed' : 'pointer',
            }}
          >
            {submitting ? 'Submitting…' : 'Submit nominations'}
          </button>
        </form>
      </main>
    </div>
  );
}
