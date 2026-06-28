'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import {
  onSnapshot,
  doc,
  collection,
  query,
  orderBy,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import QRCode from 'qrcode';
import { useAuthContext } from '@/components/AuthProvider';
import { getClientDb, getClientFunctions } from '@/lib/firebase';
import type { BallotOption } from '@/lib/types';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface SessionDoc {
  creatorUid: string;
  status: 'nominating' | 'voting' | 'results' | 'closed';
  config: { ballotCap: number };
  ballotConfirmPending: boolean;
  proposedBallot?: BallotOption[];
  ballot: BallotOption[] | null;
}

interface ParticipantDoc {
  uid: string;
  nickname: string;
  nominationsSubmitted: boolean;
  votesSubmitted: boolean;
}

// ---------------------------------------------------------------------------
// Cloud Function callers
// ---------------------------------------------------------------------------

async function callConfirmBallot(sessionId: string, ballot: BallotOption[]): Promise<void> {
  const fn = httpsCallable(getClientFunctions(), 'confirmBallot');
  await fn({ sessionId, ballot });
}

// ---------------------------------------------------------------------------
// Page component
// ---------------------------------------------------------------------------

export default function LobbyPage() {
  const { user, loading: authLoading } = useAuthContext();
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const sessionId = params.id;

  const [session, setSession] = useState<SessionDoc | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [participants, setParticipants] = useState<ParticipantDoc[]>([]);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copyMsg, setCopyMsg] = useState<string>('Copy link');
  const [nudgeMsg, setNudgeMsg] = useState<string | null>(null);

  // Ballot confirm state
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  const shareUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/s/${sessionId}`
      : `/s/${sessionId}`;
  const qrUrl = `https://nomnominate-prod.web.app/s/${sessionId}`;

  // Initialise checkedIds whenever proposedBallot arrives
  const prevProposedRef = useRef<BallotOption[] | undefined>(undefined);
  useEffect(() => {
    if (session?.proposedBallot && session.proposedBallot !== prevProposedRef.current) {
      prevProposedRef.current = session.proposedBallot;
      setCheckedIds(new Set(session.proposedBallot.map((o) => o.id)));
    }
  }, [session?.proposedBallot]);

  // Generate QR code
  useEffect(() => {
    QRCode.toDataURL(qrUrl, { width: 200, margin: 1 })
      .then(setQrDataUrl)
      .catch(console.error);
  }, [qrUrl]);

  // Auth guard
  useEffect(() => {
    if (!authLoading && !user) {
      router.replace('/app');
    }
  }, [authLoading, user, router]);

  // Realtime session listener
  useEffect(() => {
    if (!sessionId) return;
    const db = getClientDb();
    const unsub = onSnapshot(doc(db, 'sessions', sessionId), (snap) => {
      if (!snap.exists()) {
        router.replace('/app');
        return;
      }
      const data = snap.data() as SessionDoc;
      setSession(data);
      setSessionLoading(false);
    });
    return unsub;
  }, [sessionId, router]);

  // Redirect non-owners once session loads
  useEffect(() => {
    if (session && user && session.creatorUid !== user.uid) {
      router.replace('/app');
    }
  }, [session, user, router]);

  // Realtime participants roster
  useEffect(() => {
    if (!sessionId) return;
    const db = getClientDb();
    const q = query(
      collection(db, 'sessions', sessionId, 'participants'),
      orderBy('joinedAt', 'asc')
    );
    const unsub = onSnapshot(q, (snap) => {
      setParticipants(
        snap.docs.map((d) => ({ uid: d.id, ...(d.data() as Omit<ParticipantDoc, 'uid'>) }))
      );
    });
    return unsub;
  }, [sessionId]);

  async function handleCopyLink() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopyMsg('Copied!');
      setTimeout(() => setCopyMsg('Copy link'), 2000);
    } catch {
      setCopyMsg('Copy failed');
    }
  }

  function handleNudge(nickname: string) {
    setNudgeMsg(`📣 Reminder sent to ${nickname}! (push notifications coming in Phase 3)`);
    setTimeout(() => setNudgeMsg(null), 3000);
  }

  function toggleBallotItem(id: string) {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  async function handleConfirmBallot() {
    if (!session?.proposedBallot || confirming) return;
    const selected = session.proposedBallot.filter((o) => checkedIds.has(o.id));
    if (selected.length < 2) {
      setConfirmError('Please keep at least 2 options on the ballot.');
      return;
    }
    setConfirmError(null);
    setConfirming(true);
    try {
      await callConfirmBallot(sessionId, selected);
    } catch (err) {
      console.error('Failed to confirm ballot', err);
      setConfirmError('Something went wrong. Please try again.');
    } finally {
      setConfirming(false);
    }
  }

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  if (authLoading || sessionLoading) {
    return (
      <main style={{ padding: '2rem' }}>
        <p>Loading…</p>
      </main>
    );
  }

  if (!session || !user) return null;

  const submittedCount = participants.filter((p) => p.nominationsSubmitted).length;
  const votedCount = participants.filter((p) => p.votesSubmitted).length;
  const totalCount = participants.length;
  const ballotCap = session.config?.ballotCap ?? 6;
  const checkedCount = checkedIds.size;

  // ---------------------------------------------------------------------------
  // Closed
  // ---------------------------------------------------------------------------
  if (session.status === 'closed') {
    return (
      <main style={{ padding: '2rem', maxWidth: '600px' }}>
        <p style={{ color: '#555' }}>This NomNomination is closed.</p>
        <a href="/app" style={{ color: '#f97316' }}>← Back to home</a>
      </main>
    );
  }

  // ---------------------------------------------------------------------------
  // Results
  // ---------------------------------------------------------------------------
  if (session.status === 'results') {
    return (
      <main style={{ padding: '2rem', maxWidth: '600px' }}>
        <h1 style={{ marginBottom: '0.5rem' }}>Results are in! 🎉</h1>
        <button
          onClick={() => router.push(`/s/${sessionId}/result`)}
          style={{
            padding: '0.75rem 1.5rem',
            fontSize: '1rem',
            borderRadius: '6px',
            border: 'none',
            background: '#f97316',
            color: '#fff',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          See results →
        </button>
      </main>
    );
  }

  // ---------------------------------------------------------------------------
  // Voting
  // ---------------------------------------------------------------------------
  if (session.status === 'voting') {
    const progressPct = totalCount > 0 ? (votedCount / totalCount) * 100 : 0;
    return (
      <main style={{ padding: '2rem', maxWidth: '600px' }}>
        <h1 style={{ marginBottom: '0.5rem' }}>Voting is open!</h1>
        <p style={{ color: '#555', marginBottom: '1.5rem' }}>
          {votedCount} of {totalCount} voted
        </p>
        <div
          style={{
            height: '10px',
            background: '#e5e7eb',
            borderRadius: '999px',
            overflow: 'hidden',
            marginBottom: '1.5rem',
          }}
        >
          <div
            style={{
              height: '100%',
              width: `${progressPct}%`,
              background: '#3b82f6',
              borderRadius: '999px',
              transition: 'width 0.4s ease',
            }}
          />
        </div>
        <button
          onClick={() => router.push(`/s/${sessionId}/vote`)}
          style={{
            padding: '0.75rem 1.5rem',
            fontSize: '1rem',
            borderRadius: '6px',
            border: 'none',
            background: '#3b82f6',
            color: '#fff',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          Go vote →
        </button>
      </main>
    );
  }

  // ---------------------------------------------------------------------------
  // Nominating — ballot curation pending
  // ---------------------------------------------------------------------------
  if (session.status === 'nominating' && session.ballotConfirmPending && session.proposedBallot) {
    return (
      <main style={{ padding: '2rem', maxWidth: '600px' }}>
        <h1 style={{ marginBottom: '0.5rem' }}>Curate the ballot</h1>
        <p style={{ color: '#555', marginBottom: '1.5rem' }}>
          Too many nominations! Pick up to {ballotCap} options to vote on.
        </p>

        <section
          style={{
            marginBottom: '2rem',
            padding: '1.25rem',
            background: '#fffbeb',
            border: '1px solid #fde68a',
            borderRadius: '8px',
          }}
        >
          <h2 style={{ fontSize: '1rem', margin: '0 0 0.5rem' }}>🧑‍🍳 Confirm the ballot</h2>
          <p style={{ fontSize: '0.9rem', color: '#6b7280', margin: '0 0 1rem' }}>
            Pick up to {ballotCap} restaurants to vote on.{' '}
            <strong>{checkedCount}</strong> selected.
          </p>

          <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {session.proposedBallot.map((option) => {
              const checked = checkedIds.has(option.id);
              return (
                <li
                  key={option.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.75rem',
                    padding: '0.5rem 0',
                    borderBottom: '1px solid #fde68a',
                  }}
                >
                  <input
                    type="checkbox"
                    id={`ballot-${option.id}`}
                    checked={checked}
                    onChange={() => toggleBallotItem(option.id)}
                    style={{ width: '1rem', height: '1rem', cursor: 'pointer', flexShrink: 0 }}
                  />
                  <label
                    htmlFor={`ballot-${option.id}`}
                    style={{
                      flex: 1,
                      cursor: 'pointer',
                      fontSize: '0.95rem',
                      color: checked ? '#111827' : '#9ca3af',
                      textDecoration: checked ? 'none' : 'line-through',
                    }}
                  >
                    {option.emoji ? `${option.emoji} ` : ''}{option.name}
                    <span style={{ marginLeft: '0.5rem', fontSize: '0.8rem', color: '#9ca3af' }}>
                      ({option.nominationCount} {option.nominationCount === 1 ? 'nomination' : 'nominations'})
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>

          {confirmError && (
            <p style={{ color: '#dc2626', fontSize: '0.85rem', margin: '0.75rem 0 0' }}>
              {confirmError}
            </p>
          )}

          <button
            onClick={handleConfirmBallot}
            disabled={confirming || checkedCount < 2}
            title={checkedCount < 2 ? 'Select at least 2 options' : ''}
            style={{
              marginTop: '1rem',
              padding: '0.75rem 1.5rem',
              fontSize: '1rem',
              cursor: confirming || checkedCount < 2 ? 'not-allowed' : 'pointer',
              borderRadius: '6px',
              border: 'none',
              background: confirming || checkedCount < 2 ? '#9ca3af' : '#f59e0b',
              color: '#fff',
              fontWeight: 600,
            }}
          >
            {confirming ? 'Opening voting…' : 'Confirm ballot →'}
          </button>
        </section>
      </main>
    );
  }

  // ---------------------------------------------------------------------------
  // Nominating — main lobby
  // ---------------------------------------------------------------------------
  return (
    <main style={{ padding: '2rem', maxWidth: '600px' }}>
      <h1 style={{ marginBottom: '0.25rem' }}>Your NomNomination is live!</h1>
      <p style={{ color: '#555', marginBottom: '2rem' }}>
        Share this link with your group, then nominate together.
      </p>

      {/* QR + share link */}
      <section style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap', alignItems: 'flex-start', marginBottom: '2rem' }}>
        {qrDataUrl && (
          <img
            src={qrDataUrl}
            alt="QR code to join session"
            width={160}
            height={160}
            style={{ borderRadius: '8px', border: '1px solid #e5e7eb', flexShrink: 0 }}
          />
        )}
        <div style={{ flex: 1, minWidth: '180px' }}>
          <p style={{ fontSize: '0.85rem', color: '#6b7280', margin: '0 0 0.5rem' }}>
            Share this link:
          </p>
          <code
            style={{
              display: 'block',
              padding: '0.5rem',
              background: '#f3f4f6',
              borderRadius: '4px',
              fontSize: '0.8rem',
              wordBreak: 'break-all',
              marginBottom: '0.75rem',
            }}
          >
            {shareUrl}
          </code>
          <button
            onClick={handleCopyLink}
            style={{
              padding: '0.5rem 1rem',
              fontSize: '0.9rem',
              cursor: 'pointer',
              borderRadius: '6px',
              border: '1px solid #d1d5db',
              background: '#fff',
            }}
          >
            {copyMsg}
          </button>
        </div>
      </section>

      {/* Who's joined */}
      <section style={{ marginBottom: '2rem' }}>
        <h2 style={{ fontSize: '1rem', fontWeight: 600, marginBottom: '0.5rem' }}>
          Who&rsquo;s joined
        </h2>
        <p style={{ fontSize: '0.85rem', color: '#6b7280', marginBottom: '0.75rem' }}>
          {submittedCount} of {totalCount} nominated
        </p>

        {nudgeMsg && (
          <p style={{ padding: '0.5rem 0.75rem', background: '#fef9c3', borderRadius: '6px', marginBottom: '0.75rem', fontSize: '0.9rem' }}>
            {nudgeMsg}
          </p>
        )}

        {participants.length === 0 ? (
          <p style={{ color: '#9ca3af', fontSize: '0.9rem' }}>
            No one has joined yet. Share the link above!
          </p>
        ) : (
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            {participants.map((p) => (
              <li
                key={p.uid}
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
                </span>
                {!p.nominationsSubmitted && (
                  <button
                    onClick={() => handleNudge(p.nickname)}
                    style={{
                      padding: '0.25rem 0.6rem',
                      fontSize: '0.8rem',
                      cursor: 'pointer',
                      borderRadius: '4px',
                      border: '1px solid #d1d5db',
                      background: '#fff',
                    }}
                  >
                    Nudge
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* CTA */}
      <button
        onClick={() => router.push(`/s/${sessionId}/nominate`)}
        style={{
          padding: '0.75rem 1.5rem',
          fontSize: '1rem',
          borderRadius: '6px',
          border: 'none',
          background: '#f97316',
          color: '#fff',
          fontWeight: 600,
          cursor: 'pointer',
          marginBottom: '0.75rem',
          display: 'block',
        }}
      >
        I&rsquo;m ready — start nominating →
      </button>
      <p style={{ fontSize: '0.8rem', color: '#9ca3af', marginTop: '0.25rem' }}>
        You can also nudge and monitor from this page while everyone nominates.
      </p>
    </main>
  );
}
