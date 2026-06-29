'use client';

import { useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { doc, onSnapshot, updateDoc, getDoc, arrayUnion, Timestamp } from 'firebase/firestore';
import { getClientDb, getClientAuth } from '@/lib/firebase';
import HostBar from '@/components/HostBar';
import RestaurantLogo from '@/components/RestaurantLogo';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ResultOption {
  id: string;
  name: string;
  emoji?: string;
  nominationCount: number;
  score: number;
}

interface SessionData {
  status: 'nominating' | 'voting' | 'results' | 'closed';
  result?: ResultOption[];
  creatorUid: string;
  voterCount?: number;
  tieBreakMethod?: string;
}

interface StoredSession {
  sessionId: string;
  participantId: string;
  nickname: string;
}

// ---------------------------------------------------------------------------
// Confetti
// ---------------------------------------------------------------------------

function launchConfetti(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => undefined;

  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;

  const COLORS = ['#f97316', '#eab308', '#16a34a', '#3b82f6', '#ec4899', '#8b5cf6'];
  const COUNT = 60;

  const pieces = Array.from({ length: COUNT }, () => ({
    x: Math.random() * canvas.width,
    y: Math.random() * canvas.height * 0.4 - canvas.height * 0.1,
    w: Math.random() * 10 + 6,
    h: Math.random() * 6 + 4,
    color: COLORS[Math.floor(Math.random() * COLORS.length)],
    vx: (Math.random() - 0.5) * 2,
    vy: Math.random() * 2 + 1,
    angle: Math.random() * Math.PI * 2,
    spin: (Math.random() - 0.5) * 0.2,
    alpha: 1,
  }));

  const start = performance.now();
  const DURATION = 3000;
  let rafId = 0;

  function frame(now: number) {
    const elapsed = now - start;
    if (elapsed > DURATION) {
      ctx!.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    ctx!.clearRect(0, 0, canvas.width, canvas.height);

    for (const p of pieces) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.06;
      p.angle += p.spin;
      p.alpha = Math.max(0, 1 - elapsed / DURATION);

      ctx!.save();
      ctx!.globalAlpha = p.alpha;
      ctx!.translate(p.x, p.y);
      ctx!.rotate(p.angle);
      ctx!.fillStyle = p.color;
      ctx!.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx!.restore();
    }

    rafId = requestAnimationFrame(frame);
  }

  rafId = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(rafId);
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function ResultPage() {
  const params = useParams<{ sessionId: string }>();
  const sessionId = params.sessionId;

  const [session, setSession] = useState<SessionData | null>(null);
  const [storedSession, setStoredSession] = useState<StoredSession | null>(null);
  const [closing, setClosing] = useState(false);
  const [winnerSaved, setWinnerSaved] = useState(false);
  const [winnerDismissed, setWinnerDismissed] = useState(false);
  const [winnerAlreadyExists, setWinnerAlreadyExists] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const confettiFiredRef = useRef(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(`nomnominate_session_${sessionId}`);
      if (raw) {
        const parsed: StoredSession = JSON.parse(raw);
        if (parsed.sessionId === sessionId) setStoredSession(parsed);
      }
    } catch {
      // ignore
    }
  }, [sessionId]);

  useEffect(() => {
    const db = getClientDb();
    const unsub = onSnapshot(doc(db, 'sessions', sessionId), (snap) => {
      if (!snap.exists()) return;
      setSession(snap.data() as SessionData);
    });
    return unsub;
  }, [sessionId]);

  useEffect(() => {
    if (
      session?.status === 'results' &&
      session.result &&
      session.result.length > 0 &&
      !confettiFiredRef.current &&
      canvasRef.current
    ) {
      confettiFiredRef.current = true;
      const cancel = launchConfetti(canvasRef.current);
      return cancel;
    }
    return undefined;
  }, [session?.status, session?.result]);

  async function handleClose() {
    if (closing) return;
    setClosing(true);
    try {
      const db = getClientDb();
      await updateDoc(doc(db, 'sessions', sessionId), { status: 'closed' });
    } catch (err) {
      console.error('Failed to close session', err);
    } finally {
      setClosing(false);
    }
  }

  const isCreator = storedSession?.participantId === session?.creatorUid;
  const winnerId = session?.result?.[0]?.id;
  const winnerName = session?.result?.[0]?.name;

  // Check whether the winner is already in the creator's standard options.
  useEffect(() => {
    if (!isCreator || session?.status !== 'results' || !winnerId) return;
    const authUser = getClientAuth().currentUser;
    if (!authUser || authUser.isAnonymous) return;
    const db = getClientDb();
    getDoc(doc(db, 'users', authUser.uid))
      .then((snap) => {
        const opts: { name: string }[] = snap.data()?.standardOptions ?? [];
        const exists = opts.some(
          (o) => o.name.toLowerCase() === (winnerName ?? '').toLowerCase(),
        );
        setWinnerAlreadyExists(exists);
      })
      .catch(() => {});
  }, [isCreator, session?.status, winnerId, winnerName]);

  async function handleSaveWinner() {
    if (!session?.result?.[0]) return;
    const winner = session.result[0];
    const authUser = getClientAuth().currentUser;
    if (!authUser || authUser.isAnonymous) {
      setWinnerDismissed(true);
      return;
    }
    const db = getClientDb();
    try {
      await updateDoc(doc(db, 'users', authUser.uid), {
        standardOptions: arrayUnion({
          id: crypto.randomUUID(),
          name: winner.name,
          ...(winner.emoji ? { emoji: winner.emoji } : {}),
          addedAt: Timestamp.now(),
        }),
      });
      setWinnerSaved(true);
    } catch (err) {
      console.error('Failed to save winner', err);
    }
  }

  // ---------------------------------------------------------------------------
  // Counting / loading
  // ---------------------------------------------------------------------------
  if (!session || session.status === 'voting' || session.status === 'nominating') {
    return (
      <main className="max-w-lg mx-auto px-6 py-8">
        <p className="text-2xl mb-2">Counting votes… 🍕</p>
        <p className="text-brand-muted">Hang tight while the AHP math does its thing.</p>
      </main>
    );
  }

  if (session.status === 'closed') {
    return (
      <main className="max-w-lg mx-auto px-6 py-8">
        <h1 className="text-2xl font-bold mb-2">NomNomination Closed</h1>
        <p className="text-brand-muted mb-4">This NomNomination is now closed.</p>
        <a href="/app" className="text-brand-orange hover:underline">← Back to home</a>
      </main>
    );
  }

  // status === 'results'
  const result = session.result ?? [];
  const winner = result[0];
  const maxScore = winner?.score ?? 1;

  return (
    <>
      <canvas ref={canvasRef} className="fixed inset-0 w-full h-full pointer-events-none z-[9999]" />

      <div>
        {isCreator && session && (
          <HostBar
            sessionId={sessionId}
            phase="results"
            onClose={handleClose}
            closing={closing}
          />
        )}
        <main className="max-w-xl mx-auto px-6 py-8">
          {/* Coin flip notice — rendered by U10 when tieBreakMethod is set */}
          {session.tieBreakMethod === 'coinFlip' && (
            <p className="text-sm italic text-brand-muted text-center mb-4">
              🪙 This was too close to call — a coin flip decided it!
            </p>
          )}

          {/* Winner box */}
          {winner && (
            <div className="bg-brand-warm border-2 border-brand-orange rounded-2xl p-6 mb-4 text-center">
              <p className="text-xs font-bold uppercase tracking-widest text-orange-900 mb-1">
                🏆 Winner!
              </p>
              <p className="text-5xl leading-none mb-2">{winner.emoji ?? '🍽️'}</p>
              <p className="text-3xl font-bold text-orange-700">{winner.name}</p>
              <p className="text-sm text-orange-900 mt-2">
                {(winner.score * 100).toFixed(1)}% AHP score
              </p>
            </div>
          )}

          {/* Save winner prompt — only for creator signed in with Google */}
          {isCreator && winner && !winnerDismissed && !winnerSaved && !winnerAlreadyExists && (
            <div className="bg-white border border-brand-border rounded-xl px-4 py-3 mb-8 flex items-center justify-between gap-3">
              <p className="text-sm text-gray-700">
                Add <span className="font-semibold">{winner.name}</span> to your restaurant list?
              </p>
              <div className="flex gap-2 flex-shrink-0">
                <button
                  onClick={() => setWinnerDismissed(true)}
                  className="text-xs px-3 py-1.5 rounded-lg border border-brand-border text-brand-muted cursor-pointer hover:bg-gray-50"
                >
                  Skip
                </button>
                <button
                  onClick={handleSaveWinner}
                  className="text-xs px-3 py-1.5 rounded-lg bg-brand-orange text-white font-semibold cursor-pointer hover:bg-orange-600"
                >
                  Save ✓
                </button>
              </div>
            </div>
          )}
          {isCreator && winner && winnerSaved && (
            <p className="text-sm text-green-600 text-center mb-8">✓ Saved to your restaurant list!</p>
          )}
          {isCreator && winner && winnerAlreadyExists && (
            <p className="text-sm text-brand-muted text-center mb-8">Already in your restaurant list.</p>
          )}

          {/* Ranked list */}
          <h2 className="text-base font-semibold mb-4">Full rankings</h2>

          <div className="flex flex-col gap-3 mb-6">
            {result.map((option, i) => {
              const barWidth = maxScore > 0 ? (option.score / maxScore) * 100 : 0;
              const isWinner = i === 0;
              return (
                <div
                  key={option.id}
                  className={`p-3 rounded-xl border ${
                    isWinner
                      ? 'bg-brand-warm border-orange-200'
                      : 'bg-gray-50 border-brand-border'
                  }`}
                >
                  <div className="flex items-center gap-3 mb-2">
                    <span
                      className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center flex-shrink-0 ${
                        isWinner ? 'bg-yellow-400 text-white' : 'bg-gray-200 text-gray-700'
                      }`}
                    >
                      {i + 1}
                    </span>
                    <RestaurantLogo name={option.name} emoji={option.emoji} size="sm" />
                    <span className={`flex-1 ${isWinner ? 'font-bold' : 'font-normal'}`}>
                      {option.name}
                    </span>
                    <span className="text-sm text-brand-muted flex-shrink-0">
                      {(option.score * 100).toFixed(1)}%
                    </span>
                  </div>
                  <div className="h-1.5 bg-brand-border rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${isWinner ? 'bg-brand-orange' : 'bg-gray-400'}`}
                      style={{ width: `${barWidth}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Voter count */}
          {session.voterCount !== undefined && (
            <p className="text-sm text-brand-muted text-center mt-2">
              {session.voterCount} voter{session.voterCount === 1 ? '' : 's'} participated
            </p>
          )}
        </main>
      </div>
    </>
  );
}
