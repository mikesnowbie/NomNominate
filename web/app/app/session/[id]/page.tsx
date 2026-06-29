'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import {
  onSnapshot,
  doc,
  getDoc,
  collection,
  query,
  orderBy,
  runTransaction,
  Timestamp,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import QRCode from 'qrcode';
import { useAuthContext } from '@/components/AuthProvider';
import { getClientDb, getClientFunctions } from '@/lib/firebase';
import type { BallotOption } from '@/lib/types';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ResultOption {
  id: string;
  name: string;
  emoji?: string;
  score: number;
}

interface SessionDoc {
  creatorUid: string;
  status: 'nominating' | 'voting' | 'results' | 'closed';
  config: { ballotCap: number };
  ballotConfirmPending: boolean;
  proposedBallot?: BallotOption[];
  ballot: BallotOption[] | null;
  result?: ResultOption[];
}

interface ParticipantDoc {
  uid: string;
  nickname: string;
  nominationsSubmitted: boolean;
  votesSubmitted: boolean;
}

// ---------------------------------------------------------------------------
// Cloud Function caller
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

  // Save-winner state
  const [winnerDismissed, setWinnerDismissed] = useState(false);
  const [winnerSaved, setWinnerSaved] = useState(false);
  const [winnerAlreadyExists, setWinnerAlreadyExists] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const shareUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/s/${sessionId}`
      : `/s/${sessionId}`;
  const qrUrl = `https://nomnominate-prod.web.app/s/${sessionId}`;

  const prevProposedRef = useRef<BallotOption[] | undefined>(undefined);
  useEffect(() => {
    if (session?.proposedBallot && session.proposedBallot !== prevProposedRef.current) {
      prevProposedRef.current = session.proposedBallot;
      setCheckedIds(new Set(session.proposedBallot.map((o) => o.id)));
    }
  }, [session?.proposedBallot]);

  useEffect(() => {
    QRCode.toDataURL(qrUrl, { width: 200, margin: 1 })
      .then(setQrDataUrl)
      .catch(console.error);
  }, [qrUrl]);

  useEffect(() => {
    if (!authLoading && !user) router.replace('/app');
  }, [authLoading, user, router]);

  useEffect(() => {
    if (!sessionId) return;
    const db = getClientDb();
    const unsub = onSnapshot(doc(db, 'sessions', sessionId), (snap) => {
      if (!snap.exists()) {
        router.replace('/app');
        return;
      }
      setSession(snap.data() as SessionDoc);
      setSessionLoading(false);
    });
    return unsub;
  }, [sessionId, router]);

  useEffect(() => {
    if (session && user && session.creatorUid !== user.uid) router.replace('/app');
  }, [session, user, router]);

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

  const lobbyWinnerId = session?.result?.[0]?.id;
  const lobbyWinnerName = session?.result?.[0]?.name;

  // Check if winner is already in standardOptions when results arrive
  useEffect(() => {
    if (session?.status !== 'results' || !user || !lobbyWinnerId) return;
    const db = getClientDb();
    getDoc(doc(db, 'users', user.uid))
      .then((snap) => {
        const opts: { name: string }[] = snap.data()?.standardOptions ?? [];
        const exists = opts.some(
          (o) => o.name.toLowerCase() === (lobbyWinnerName ?? '').toLowerCase(),
        );
        setWinnerAlreadyExists(exists);
      })
      .catch(() => {});
  }, [session?.status, lobbyWinnerId, lobbyWinnerName, user]);

  // ---------------------------------------------------------------------------
  // Handlers
  // ---------------------------------------------------------------------------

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
      if (next.has(id)) next.delete(id);
      else next.add(id);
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

  async function handleSaveWinner() {
    if (!user || !session?.result?.[0] || isSaving) return;
    setIsSaving(true);
    const winner = session.result[0];
    const db = getClientDb();
    const userRef = doc(db, 'users', user.uid);
    try {
      await runTransaction(db, async (transaction) => {
        const userSnap = await transaction.get(userRef);
        const existing: { name: string }[] = userSnap.data()?.standardOptions ?? [];
        const alreadySaved = existing.some(
          (o) => o.name.toLowerCase() === winner.name.toLowerCase()
        );
        if (alreadySaved) return;
        const newOption = {
          id: crypto.randomUUID(),
          name: winner.name,
          ...(winner.emoji ? { emoji: winner.emoji } : {}),
          addedAt: Timestamp.now(),
        };
        transaction.update(userRef, {
          standardOptions: [...existing, newOption],
        });
      });
      setWinnerSaved(true);
    } catch (err) {
      console.error('Failed to save winner', err);
    } finally {
      setIsSaving(false);
    }
  }

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  if (authLoading || sessionLoading) {
    return (
      <main className="p-8">
        <p className="text-brand-muted">Loading…</p>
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
      <main className="max-w-2xl mx-auto px-6 py-8">
        <p className="text-brand-muted mb-4">This NomNomination is closed.</p>
        <a href="/app" className="text-brand-orange hover:underline">← Back to home</a>
      </main>
    );
  }

  // ---------------------------------------------------------------------------
  // Results
  // ---------------------------------------------------------------------------
  if (session.status === 'results') {
    const winner = session.result?.[0];
    const showSavePrompt =
      winner && !winnerDismissed && !winnerSaved && !winnerAlreadyExists;

    return (
      <main className="max-w-2xl mx-auto px-6 py-8">
        <h1 className="text-2xl font-bold mb-4">Results are in! 🎉</h1>

        {showSavePrompt && (
          <div className="mb-6 p-4 bg-brand-warm border border-orange-200 rounded-xl">
            <p className="font-semibold mb-3">
              🌟 {winner.emoji} {winner.name} won! Add it to your restaurant list?
            </p>
            <div className="flex gap-3">
              <button
                onClick={handleSaveWinner}
                disabled={isSaving}
                className="px-4 py-2 rounded-lg bg-brand-orange text-white font-semibold text-sm cursor-pointer hover:bg-orange-600 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Yes, save it
              </button>
              <button
                onClick={() => setWinnerDismissed(true)}
                className="px-4 py-2 rounded-lg border border-brand-border bg-white text-sm cursor-pointer hover:bg-gray-50"
              >
                Skip
              </button>
            </div>
          </div>
        )}

        {winnerSaved && winner && (
          <p className="text-sm text-green-600 mb-4">
            ✓ {winner.name} added to your restaurants!
          </p>
        )}

        <button
          onClick={() => router.push(`/s/${sessionId}/result`)}
          className="py-3 px-6 rounded-xl bg-brand-orange text-white font-bold cursor-pointer hover:bg-orange-600 transition-colors"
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
      <main className="max-w-2xl mx-auto px-6 py-8">
        <h1 className="text-2xl font-bold mb-2">Voting is open!</h1>
        <p className="text-brand-muted mb-4">{votedCount} of {totalCount} voted</p>
        <div className="h-2.5 bg-brand-border rounded-full overflow-hidden mb-6">
          <div
            className="h-full bg-blue-500 rounded-full transition-[width] duration-[400ms]"
            style={{ width: `${progressPct}%` }}
          />
        </div>
        <button
          onClick={() => router.push(`/s/${sessionId}/vote`)}
          className="py-3 px-6 rounded-xl bg-blue-500 text-white font-bold cursor-pointer hover:bg-blue-600 transition-colors"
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
      <main className="max-w-2xl mx-auto px-6 py-8">
        <h1 className="text-2xl font-bold mb-2">Curate the ballot</h1>
        <p className="text-brand-muted mb-6">
          Too many nominations! Pick up to {ballotCap} options to vote on.
        </p>

        <section className="mb-8 p-5 bg-yellow-50 border border-yellow-200 rounded-xl">
          <h2 className="text-base font-semibold mb-1">🧑‍🍳 Confirm the ballot</h2>
          <p className="text-sm text-brand-muted mb-4">
            Pick up to {ballotCap} restaurants to vote on.{' '}
            <strong>{checkedCount}</strong> selected.
          </p>

          <ul className="list-none m-0 p-0">
            {session.proposedBallot.map((option) => {
              const checked = checkedIds.has(option.id);
              return (
                <li
                  key={option.id}
                  className="flex items-center gap-3 py-2 border-b border-yellow-200"
                >
                  <input
                    type="checkbox"
                    id={`ballot-${option.id}`}
                    checked={checked}
                    onChange={() => toggleBallotItem(option.id)}
                    className="w-4 h-4 cursor-pointer flex-shrink-0 accent-orange-500"
                  />
                  <label
                    htmlFor={`ballot-${option.id}`}
                    className={`flex-1 cursor-pointer text-sm ${
                      checked ? 'text-gray-900' : 'text-gray-400 line-through'
                    }`}
                  >
                    {option.emoji ? `${option.emoji} ` : ''}{option.name}
                    <span className="ml-2 text-xs text-gray-400">
                      ({option.nominationCount} {option.nominationCount === 1 ? 'nomination' : 'nominations'})
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>

          {confirmError && (
            <p className="text-red-600 text-sm mt-3">{confirmError}</p>
          )}

          <button
            onClick={handleConfirmBallot}
            disabled={confirming || checkedCount < 2}
            title={checkedCount < 2 ? 'Select at least 2 options' : ''}
            className={`mt-4 py-3 px-6 rounded-xl font-bold text-white transition-colors ${
              confirming || checkedCount < 2
                ? 'bg-gray-400 cursor-not-allowed'
                : 'bg-yellow-500 hover:bg-yellow-600 cursor-pointer'
            }`}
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
    <main className="max-w-2xl mx-auto px-6 py-8">
      <h1 className="text-2xl font-bold mb-1">Your NomNomination is live!</h1>
      <p className="text-brand-muted mb-6">
        Share this link with your group, then nominate together.
      </p>

      {/* QR + share link */}
      <section className="flex gap-6 flex-wrap items-start mb-8">
        {qrDataUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={qrDataUrl}
            alt="QR code to join session"
            width={160}
            height={160}
            className="rounded-lg border border-brand-border flex-shrink-0"
          />
        )}
        <div className="flex-1 min-w-44">
          <p className="text-sm text-brand-muted mb-2">Share this link:</p>
          <code className="block p-2 bg-gray-100 rounded text-xs break-all mb-3">
            {shareUrl}
          </code>
          <button
            onClick={handleCopyLink}
            className="py-2 px-4 rounded-lg border border-brand-border bg-white text-sm cursor-pointer hover:bg-gray-50"
          >
            {copyMsg}
          </button>
        </div>
      </section>

      {/* Who's joined */}
      <section className="mb-8">
        <h2 className="text-base font-semibold mb-1">Who&rsquo;s joined</h2>
        <p className="text-sm text-brand-muted mb-3">{submittedCount} of {totalCount} nominated</p>

        {nudgeMsg && (
          <p className="p-3 bg-yellow-50 rounded-lg mb-3 text-sm">{nudgeMsg}</p>
        )}

        {participants.length === 0 ? (
          <p className="text-gray-400 text-sm">No one has joined yet. Share the link above!</p>
        ) : (
          <ul className="flex flex-col gap-2 list-none p-0 m-0">
            {participants.map((p) => (
              <li
                key={p.uid}
                className="flex items-center justify-between px-3 py-2 bg-gray-50 rounded-lg border border-brand-border"
              >
                <span className={p.nominationsSubmitted ? 'font-semibold' : 'font-normal'}>
                  {p.nominationsSubmitted ? '✓ ' : ''}{p.nickname}
                </span>
                {!p.nominationsSubmitted && (
                  <button
                    onClick={() => handleNudge(p.nickname)}
                    className="text-xs px-2 py-1 rounded border border-brand-border bg-white cursor-pointer hover:bg-gray-100"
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
        className="block w-full max-w-xs py-3 px-6 rounded-xl bg-brand-orange text-white font-bold cursor-pointer hover:bg-orange-600 transition-colors mb-2"
      >
        I&rsquo;m ready — start nominating →
      </button>
      <p className="text-xs text-gray-400 mt-1">
        You can also nudge and monitor from this page while everyone nominates.
      </p>
    </main>
  );
}
