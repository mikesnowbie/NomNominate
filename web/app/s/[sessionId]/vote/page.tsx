'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { doc, collection, onSnapshot, getDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { getClientDb, getClientFunctions } from '@/lib/firebase';
import { submitBallot } from '@/lib/ballots';
import type { BallotOption } from '@/lib/types';
import { processVoterBallot } from '@/lib/ahp';
import HostBar from '@/components/HostBar';
import RestaurantLogo from '@/components/RestaurantLogo';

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
  lastSeen?: { toMillis: () => number };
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

function sliderToJudgment(v: number, leftIsSmaller: boolean): number {
  if (v === 0) return 1;
  const intensity = Math.abs(v) + 1;
  if (v > 0) {
    return leftIsSmaller ? intensity : -intensity;
  } else {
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

function crLabel(cr: number, pairCount: number): { text: string; className: string } {
  if (pairCount <= 1) {
    return { text: '✓ Easy — only one comparison!', className: 'text-green-600' };
  }
  if (cr < 0.1) return { text: '✓ Your preferences are consistent', className: 'text-green-600' };
  if (cr <= 0.2) return { text: "⚠️ Slightly inconsistent — that's OK", className: 'text-amber-600' };
  return {
    text: '🌀 Your taste is chaotic — consider reviewing your comparisons',
    className: 'text-red-600',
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

  const buildJudgments = useCallback((): Record<string, number> => {
    const j: Record<string, number> = {};
    for (const pair of pairs) {
      const v = sliders[pair.key] ?? 0;
      j[pair.key] = sliderToJudgment(v, pair.leftIsSmaller);
    }
    return j;
  }, [pairs, sliders]);

  const judgments = buildJudgments();
  const crResult = optionIds.length >= 2 ? processVoterBallot(optionIds, judgments) : null;
  const cr = crResult?.consistencyRatio ?? 0;
  const crInfo = crLabel(cr, pairs.length);
  // Center (0) = equal preference = judgment of 1, which is valid AHP input.
  // Only gate on pairs existing, not on all sliders being non-zero.
  const allAnswered = pairs.length > 0;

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
    } catch (err) {
      console.error('Failed to tabulate results', err);
    } finally {
      setTabulating(false);
    }
  }

  // ---------------------------------------------------------------------------
  // Loading states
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
        <main className="max-w-lg mx-auto px-6 py-8">
          <h1 className="text-2xl font-bold mb-2">Your vote is in! 🗳️</h1>
          <p className="text-brand-muted mb-6">Waiting for others to vote…</p>

          <div className="mb-6">
            <div className="flex justify-between text-sm text-brand-muted mb-1">
              <span>Votes received</span>
              <span>{votedCount} of {totalParticipants}</span>
            </div>
            <div className="h-2.5 bg-brand-border rounded-full overflow-hidden">
              <div
                className="h-full bg-brand-orange rounded-full transition-[width] duration-400"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          <h2 className="text-base font-semibold mb-3">Participants</h2>
          <ul className="flex flex-col gap-2 p-0 m-0 list-none">
            {Array.from(participants.entries()).map(([pid, p]) => {
              const isAway = p.lastSeen
                ? Date.now() - p.lastSeen.toMillis() > 300_000
                : false;
              return (
                <li
                  key={pid}
                  className="flex items-center px-3 py-2 bg-gray-50 rounded-lg border border-brand-border"
                >
                  <span className={p.votesSubmitted ? 'font-semibold' : 'font-normal'}>
                    {p.votesSubmitted ? '✓ ' : ''}{p.nickname}
                  </span>
                  {pid === storedSession.participantId && (
                    <span className="text-gray-400 text-xs ml-1"> (you)</span>
                  )}
                  {isAway && pid !== storedSession.participantId && (
                    <span className="text-gray-400 text-xs italic ml-1"> (away?)</span>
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
      <main className="max-w-xl mx-auto px-6 py-8">
        <h1 className="text-2xl font-bold mb-1">Cast your vote</h1>
        <p className="text-brand-muted mb-7">
          Hi {storedSession.nickname}! Drag each slider toward the option you prefer. Leaving it in the middle means equal preference.
        </p>

        {pairs.length > 0 && (
          <div className="flex gap-1.5 flex-wrap mb-6">
            {pairs.map((pair) => {
              const answered = (sliders[pair.key] ?? 0) !== 0;
              return (
                <div
                  key={pair.key}
                  className={`w-3 h-3 rounded-full flex-shrink-0 transition-colors duration-200 ${
                    answered ? 'bg-brand-orange' : 'bg-brand-border'
                  }`}
                />
              );
            })}
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-6">
          {pairs.map((pair) => {
            const v = sliders[pair.key] ?? 0;
            const label = preferenceLabel(v, pair.left, pair.right);

            return (
              <div
                key={pair.key}
                className="p-5 rounded-xl border border-brand-border bg-gray-50 shadow-sm"
              >
                <div className="flex items-center justify-center gap-3 mb-3">
                  <div className="flex items-center gap-2">
                    <RestaurantLogo name={pair.left.name} emoji={pair.left.emoji} size="sm" />
                    <span className="font-bold text-base text-gray-800">{pair.left.name}</span>
                  </div>
                  <span className="text-brand-muted text-sm font-medium">vs</span>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-base text-gray-800">{pair.right.name}</span>
                    <RestaurantLogo name={pair.right.name} emoji={pair.right.emoji} size="sm" />
                  </div>
                </div>

                <div className="flex justify-between text-xs mb-1">
                  <span className={v > 0 ? 'font-bold text-brand-orange' : 'font-normal text-brand-muted'}>
                    {pair.left.name}
                  </span>
                  <span className={v === 0 ? 'font-bold text-gray-700' : 'font-normal text-brand-muted'}>
                    Equal
                  </span>
                  <span className={v < 0 ? 'font-bold text-brand-orange' : 'font-normal text-brand-muted'}>
                    {pair.right.name}
                  </span>
                </div>

                <input
                  type="range"
                  min={-8}
                  max={8}
                  step={1}
                  value={-v}
                  onChange={(e) => handleSlider(pair.key, -parseInt(e.target.value, 10))}
                  className="w-full cursor-pointer accent-orange-500"
                />

                <p
                  className={`mt-1.5 text-sm text-center ${
                    v === 0 ? 'text-gray-400 italic' : 'text-gray-700'
                  }`}
                >
                  {label}
                </p>
              </div>
            );
          })}

          {ballot.length >= 2 && (
            <p
              className={`p-3 rounded-lg bg-gray-50 border border-brand-border text-sm font-medium ${crInfo.className}`}
            >
              {crInfo.text}
            </p>
          )}

          {submitError && <p className="text-red-600 text-sm">{submitError}</p>}

          <button
            type="submit"
            disabled={!allAnswered || submitting}
            className={`w-full py-3 rounded-xl font-bold text-white transition-colors ${
              !allAnswered || submitting
                ? 'bg-gray-300 cursor-not-allowed'
                : 'bg-brand-orange hover:bg-orange-600 cursor-pointer'
            }`}
          >
            {submitting ? 'Submitting…' : 'Submit my vote'}
          </button>
        </form>
      </main>
    </div>
  );
}
