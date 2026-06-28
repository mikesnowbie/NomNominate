'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { doc, collection, onSnapshot, getDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { getClientDb, getClientFunctions } from '@/lib/firebase';
import { submitBallot } from '@/lib/ballots';
import type { BallotOption } from '@/lib/types';
import { processVoterBallot } from '@nomnominate/ahp';
import HostBar from '@/components/HostBar';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface SessionData {
  status: 'nominating' | 'voting' | 'results' | 'closed';
  ballot: BallotOption[];
  creatorUid: string;
}

interface ParticipantData {
  nickname: string;
  votesSubmitted: boolean;
}

interface StoredSession {
  sessionId: string;
  participantId: string;
  nickname: string;
}

interface Pair {
  left: BallotOption;
  right: BallotOption;
  key: string;
  leftIsSmaller: boolean;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const STORAGE_KEY_PREFIX = 'nomnominate_session_';

function makePairKey(idA: string, idB: string): string {
  return idA < idB ? `${idA}__${idB}` : `${idB}__${idA}`;
}

function buildPairs(ballot: BallotOption[]): Pair[] {
  const pairs: Pair[] = [];
  for (let i = 0; i < ballot.length; i++) {
    for (let j = i + 1; j < ballot.length; j++) {
      const left = ballot[i];
      const right = ballot[j];
      pairs.push({
        left,
        right,
        key: makePairKey(left.id, right.id),
        leftIsSmaller: left.id < right.id,
      });
    }
  }
  return pairs;
}

/**
 * Convert a slider value for pair (left, right) to a signed Saaty judgment
 * keyed by pairKey convention (smaller id first → positive means smaller id preferred).
 *
 * Slider v > 0  → left preferred at intensity v+1
 * Slider v < 0  → right preferred at intensity |v|+1
 * Slider v = 0  → equal → judgment 1
 *
 * If left is the smaller id: left preferred = positive judgment.
 * If left is the larger id:  left preferred = negative judgment (larger-id preferred).
 */
function sliderToJudgment(v: number, leftIsSmaller: boolean): number {
  if (v === 0) return 1;
  const intensity = Math.abs(v) + 1;
  if (v > 0) {
    // left preferred
    return leftIsSmaller ? intensity : -intensity;
  } else {
    // right preferred
    return leftIsSmaller ? -intensity : intensity;
  }
}

function preferenceLabel(v: number, left: BallotOption, right: BallotOption): string {
  if (v === 0) return 'Equal preference';
  const preferred = v > 0 ? left.name : right.name;
  const abs = Math.abs(v);
  if (abs === 1) return `Slightly prefer ${preferred}`;
  if (abs <= 3) return `Moderately prefer ${preferred}`;
  if (abs <= 5) return `Strongly prefer ${preferred}`;
  if (abs <= 7) return `Very strongly prefer ${preferred}`;
  return `Extremely prefer ${preferred}`;
}

function crLabel(cr: number, pairCount: number): { text: string; color: string } {
  if (pairCount <= 1) {
    return { text: '✓ Easy — only one comparison!', color: '#16a34a' };
  }
  if (cr < 0.1) return { text: '✓ Your preferences are consistent', color: '#16a34a' };
  if (cr <= 0.2) return { text: "⚠️ Slightly inconsistent — that's OK", color: '#d97706' };
  return {
    text: '🌀 Your taste is chaotic — consider reviewing your comparisons',
    color: '#dc2626',
  };
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function VotePage() {
  const params = useParams<{ sessionId: string }>();
  const sessionId = params.sessionId;
  const router = useRouter();

  const [storedSession, setStoredSession] = useState<StoredSession | null>(null);
  const [initDone, setInitDone] = useState(false);

  const [session, setSession] = useState<SessionData | null>(null);
  const [participants, setParticipants] = useState<Map<string, ParticipantData>>(new Map());

  // sliders: pairKey → slider value (-8..+8)
  const [sliders, setSliders] = useState<Record<string, number>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [tabulating, setTabulating] = useState(false);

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
      .catch(() => {
        // Network error — leave user on page
      });
  }, [initDone, storedSession, sessionId, router]);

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
        snap.docs.forEach((d) => {
          map.set(d.id, d.data() as ParticipantData);
        });
        setParticipants(map);
      },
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
    if (session.status === 'nominating') {
      redirectedRef.current = true;
      router.replace(`/s/${sessionId}/nominate`);
    } else if (session.status === 'results') {
      redirectedRef.current = true;
      router.replace(`/s/${sessionId}/result`);
    }
  }, [session, sessionId, router]);

  // ---------------------------------------------------------------------------
  // Derived state
  // ---------------------------------------------------------------------------
  const myParticipant = storedSession ? participants.get(storedSession.participantId) : undefined;
  const hasSubmitted = myParticipant?.votesSubmitted === true;

  const totalParticipants = participants.size;
  const votedCount = Array.from(participants.values()).filter((p) => p.votesSubmitted).length;

  const ballot = session?.ballot ?? [];
  const pairs = buildPairs(ballot);
  const optionIds = ballot.map((o) => o.id);

  const isCreator = storedSession?.participantId === session?.creatorUid;

  // Build judgments map from slider state — stable reference via useCallback
  const buildJudgments = useCallback((): Record<string, number> => {
    const j: Record<string, number> = {};
    for (const pair of pairs) {
      const v = sliders[pair.key] ?? 0;
      j[pair.key] = sliderToJudgment(v, pair.leftIsSmaller);
    }
    return j;
  }, [pairs, sliders]);

  const judgments = buildJudgments();

  // Live CR (only meaningful when ≥2 options)
  const crResult = optionIds.length >= 2 ? processVoterBallot(optionIds, judgments) : null;
  const cr = crResult?.consistencyRatio ?? 0;
  const crInfo = crLabel(cr, pairs.length);

  const allAnswered = pairs.length > 0 && pairs.every((p) => (sliders[p.key] ?? 0) !== 0);

  // ---------------------------------------------------------------------------
  // Handlers
  // ---------------------------------------------------------------------------
  function handleSlider(key: string, value: number) {
    setSliders((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!storedSession || !allAnswered) return;

    setSubmitting(true);
    setSubmitError(null);

    try {
      const finalJudgments = buildJudgments();
      const result = processVoterBallot(optionIds, finalJudgments);
      await submitBallot(sessionId, storedSession.participantId, {
        judgments: finalJudgments,
        cr: result.consistencyRatio,
        voterWeight: result.weight,
      });
      // onSnapshot will flip myParticipant.votesSubmitted → shows waiting screen
    } catch (err) {
      console.error('Vote submission failed', err);
      setSubmitError('Something went wrong. Please try again.');
      setSubmitting(false);
    }
  }

  async function handleTabulateResults() {
    if (tabulating) return;
    setTabulating(true);
    try {
      const fn = httpsCallable(getClientFunctions(), 'tabulateResults');
      await fn({ sessionId });
      // onSnapshot will update status to 'results' and phase routing will redirect
    } catch (err) {
      console.error('Failed to tabulate results', err);
    } finally {
      setTabulating(false);
    }
  }

  // ---------------------------------------------------------------------------
  // Loading states (no HostBar)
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
  // Waiting screen (already submitted)
  // ---------------------------------------------------------------------------
  if (hasSubmitted) {
    const progressPct = totalParticipants > 0 ? (votedCount / totalParticipants) * 100 : 0;

    return (
      <div>
        {isCreator && session && (
          <HostBar
            sessionId={sessionId}
            phase="voting"
            votedCount={votedCount}
            totalCount={totalParticipants}
            onTabulate={handleTabulateResults}
            tabulating={tabulating}
          />
        )}
        <main style={{ padding: '2rem', maxWidth: '480px' }}>
          <h1 style={{ marginBottom: '0.5rem' }}>Your vote is in! 🗳️</h1>
          <p style={{ color: '#555', marginBottom: '1.5rem' }}>Waiting for others to vote…</p>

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
              <span>Votes received</span>
              <span>
                {votedCount} of {totalParticipants}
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

          <h2 style={{ fontSize: '1rem', fontWeight: 600, marginBottom: '0.75rem' }}>
            Participants
          </h2>
          <ul
            style={{
              listStyle: 'none',
              padding: 0,
              margin: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: '0.5rem',
            }}
          >
            {Array.from(participants.entries()).map(([pid, p]) => (
              <li
                key={pid}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  padding: '0.5rem 0.75rem',
                  background: '#f9fafb',
                  borderRadius: '6px',
                  border: '1px solid #e5e7eb',
                }}
              >
                <span>
                  {p.votesSubmitted ? '✓ ' : ''}
                  <span style={{ fontWeight: p.votesSubmitted ? 600 : 400 }}>{p.nickname}</span>
                  {pid === storedSession.participantId && (
                    <span style={{ color: '#9ca3af', fontSize: '0.8rem' }}> (you)</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </main>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // Voting form
  // ---------------------------------------------------------------------------
  return (
    <div>
      {isCreator && session && (
        <HostBar
          sessionId={sessionId}
          phase="voting"
          votedCount={votedCount}
          totalCount={totalParticipants}
          onTabulate={handleTabulateResults}
          tabulating={tabulating}
        />
      )}
      <main style={{ padding: '2rem', maxWidth: '560px' }}>
        <h1 style={{ marginBottom: '0.25rem' }}>Cast your vote</h1>
        <p style={{ color: '#555', marginBottom: '1.75rem' }}>
          Hi {storedSession.nickname}! For each pair, drag the slider toward the option you prefer.
        </p>

        {/* Progress dots */}
        {pairs.length > 0 && (
          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginBottom: '1.5rem' }}>
            {pairs.map((pair) => {
              const answered = (sliders[pair.key] ?? 0) !== 0;
              return (
                <div
                  key={pair.key}
                  style={{
                    width: '12px',
                    height: '12px',
                    borderRadius: '50%',
                    background: answered ? '#f97316' : '#e5e7eb',
                    transition: 'background 0.2s ease',
                    flexShrink: 0,
                  }}
                />
              );
            })}
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}
        >
          {pairs.map((pair) => {
            const v = sliders[pair.key] ?? 0;
            const label = preferenceLabel(v, pair.left, pair.right);

            return (
              <div
                key={pair.key}
                style={{
                  padding: '1.25rem',
                  borderRadius: '10px',
                  border: '1px solid #e5e7eb',
                  background: '#fafafa',
                }}
              >
                {/* Pair label */}
                <p
                  style={{
                    margin: '0 0 0.75rem',
                    fontWeight: 600,
                    fontSize: '1rem',
                    textAlign: 'center',
                    color: '#1f2937',
                  }}
                >
                  {pair.left.emoji ? `${pair.left.emoji} ` : ''}
                  {pair.left.name}
                  {'  vs  '}
                  {pair.right.emoji ? `${pair.right.emoji} ` : ''}
                  {pair.right.name}
                </p>

                {/* Side labels */}
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: '0.78rem',
                    marginBottom: '0.25rem',
                  }}
                >
                  <span
                    style={{
                      fontWeight: v > 0 ? 700 : 400,
                      color: v > 0 ? '#f97316' : '#6b7280',
                    }}
                  >
                    {pair.left.name}
                  </span>
                  <span
                    style={{
                      fontWeight: v === 0 ? 700 : 400,
                      color: v === 0 ? '#374151' : '#6b7280',
                    }}
                  >
                    Equal
                  </span>
                  <span
                    style={{
                      fontWeight: v < 0 ? 700 : 400,
                      color: v < 0 ? '#f97316' : '#6b7280',
                    }}
                  >
                    {pair.right.name}
                  </span>
                </div>

                {/* Slider */}
                <input
                  type="range"
                  min={-8}
                  max={8}
                  step={1}
                  value={-v}
                  onChange={(e) => handleSlider(pair.key, -parseInt(e.target.value, 10))}
                  style={{ width: '100%', cursor: 'pointer', accentColor: '#f97316' }}
                />

                {/* Preference strength */}
                <p
                  style={{
                    margin: '0.4rem 0 0',
                    fontSize: '0.85rem',
                    textAlign: 'center',
                    color: v === 0 ? '#9ca3af' : '#374151',
                    fontStyle: v === 0 ? 'italic' : 'normal',
                  }}
                >
                  {label}
                </p>
              </div>
            );
          })}

          {/* Live CR feedback */}
          {ballot.length >= 2 && (
            <p
              style={{
                margin: 0,
                padding: '0.75rem 1rem',
                borderRadius: '8px',
                background: '#f9fafb',
                border: '1px solid #e5e7eb',
                fontSize: '0.9rem',
                color: crInfo.color,
                fontWeight: 500,
              }}
            >
              {crInfo.text}
            </p>
          )}

          {submitError && (
            <p style={{ color: '#c00', margin: 0, fontSize: '0.9rem' }}>{submitError}</p>
          )}

          <button
            type="submit"
            disabled={!allAnswered || submitting}
            style={{
              padding: '0.85rem',
              fontSize: '1rem',
              fontWeight: 600,
              borderRadius: '6px',
              border: 'none',
              background: !allAnswered || submitting ? '#ccc' : '#f97316',
              color: '#fff',
              cursor: !allAnswered || submitting ? 'not-allowed' : 'pointer',
            }}
          >
            {submitting ? 'Submitting…' : 'Submit my vote'}
          </button>
        </form>
      </main>
    </div>
  );
}
