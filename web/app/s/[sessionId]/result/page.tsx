'use client';

import { useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { doc, onSnapshot, updateDoc } from 'firebase/firestore';
import { getClientDb } from '@/lib/firebase';
import HostBar from '@/components/HostBar';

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
      p.vy += 0.06; // gravity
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

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const confettiFiredRef = useRef(false);

  // Restore from localStorage (best-effort — results are public)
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

  // Subscribe to session
  useEffect(() => {
    const db = getClientDb();
    const unsub = onSnapshot(doc(db, 'sessions', sessionId), (snap) => {
      if (!snap.exists()) return;
      setSession(snap.data() as SessionData);
    });
    return unsub;
  }, [sessionId]);

  // Confetti on first results render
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

  // Close session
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

  // ---------------------------------------------------------------------------
  // Render: loading / counting
  // ---------------------------------------------------------------------------
  if (!session || session.status === 'voting' || session.status === 'nominating') {
    return (
      <main style={{ padding: '2rem', maxWidth: '480px' }}>
        <p style={{ fontSize: '1.5rem' }}>Counting votes… 🍕</p>
        <p style={{ color: '#6b7280' }}>Hang tight while the AHP math does its thing.</p>
      </main>
    );
  }

  if (session.status === 'closed') {
    return (
      <main style={{ padding: '2rem', maxWidth: '480px' }}>
        <h1>NomNomination Closed</h1>
        <p style={{ color: '#555' }}>This NomNomination is now closed.</p>
        <a href="/app" style={{ color: '#f97316' }}>← Back to home</a>
      </main>
    );
  }

  // status === 'results'
  const result = session.result ?? [];
  const winner = result[0];
  const maxScore = winner?.score ?? 1;

  return (
    <>
      {/* Confetti canvas — fixed, full viewport, non-interactive */}
      <canvas
        ref={canvasRef}
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: '100vw',
          height: '100vh',
          pointerEvents: 'none',
          zIndex: 9999,
        }}
      />

      <div>
        {isCreator && session && (
          <HostBar
            sessionId={sessionId}
            phase="results"
            onClose={handleClose}
            closing={closing}
          />
        )}
        <main style={{ padding: '2rem', maxWidth: '540px' }}>
          {/* Winner box */}
          {winner && (
            <div
              style={{
                background: '#fff7ed',
                border: '2px solid #f97316',
                borderRadius: '12px',
                padding: '1.5rem',
                marginBottom: '2rem',
                textAlign: 'center',
              }}
            >
              <p
                style={{
                  margin: '0 0 0.25rem',
                  fontSize: '0.85rem',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.08em',
                  color: '#9a3412',
                }}
              >
                🏆 Winner!
              </p>
              <p style={{ margin: '0 0 0.25rem', fontSize: '3rem', lineHeight: 1 }}>
                {winner.emoji ?? '🍽️'}
              </p>
              <p
                style={{
                  margin: 0,
                  fontSize: '1.75rem',
                  fontWeight: 700,
                  color: '#c2410c',
                }}
              >
                {winner.name}
              </p>
              <p style={{ margin: '0.5rem 0 0', fontSize: '0.9rem', color: '#9a3412' }}>
                {(winner.score * 100).toFixed(1)}% AHP score
              </p>
            </div>
          )}

          {/* Ranked list */}
          <h2 style={{ fontSize: '1rem', fontWeight: 600, marginBottom: '1rem' }}>
            Full rankings
          </h2>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginBottom: '2rem' }}>
            {result.map((option, i) => {
              const barWidth = maxScore > 0 ? (option.score / maxScore) * 100 : 0;
              return (
                <div
                  key={option.id}
                  style={{
                    padding: '0.75rem 1rem',
                    background: i === 0 ? '#fff7ed' : '#f9fafb',
                    border: `1px solid ${i === 0 ? '#fed7aa' : '#e5e7eb'}`,
                    borderRadius: '8px',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.75rem',
                      marginBottom: '0.5rem',
                    }}
                  >
                    <span
                      style={{
                        width: '1.5rem',
                        height: '1.5rem',
                        borderRadius: '50%',
                        background: i === 0 ? '#eab308' : '#e5e7eb',
                        color: i === 0 ? '#fff' : '#374151',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '0.75rem',
                        fontWeight: 700,
                        flexShrink: 0,
                      }}
                    >
                      {i + 1}
                    </span>
                    <span style={{ fontSize: '1.2rem' }}>{option.emoji ?? '🍽️'}</span>
                    <span style={{ fontWeight: i === 0 ? 700 : 400, flex: 1 }}>
                      {option.name}
                    </span>
                    <span style={{ fontSize: '0.85rem', color: '#6b7280', flexShrink: 0 }}>
                      {(option.score * 100).toFixed(1)}%
                    </span>
                  </div>
                  {/* Score bar */}
                  <div
                    style={{
                      height: '6px',
                      background: '#e5e7eb',
                      borderRadius: '999px',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        height: '100%',
                        width: `${barWidth}%`,
                        background: i === 0 ? '#f97316' : '#9ca3af',
                        borderRadius: '999px',
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

        </main>
      </div>
    </>
  );
}
