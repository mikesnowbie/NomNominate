import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { signInWithGoogle, signOut } from '@/lib/auth';
import { useAuthContext } from '@/components/AuthProvider';
import {
  onSnapshot,
  query,
  collection,
  where,
  updateDoc,
  doc,
} from 'firebase/firestore';
import { getClientDb } from '@/lib/firebase';

interface ActiveSession {
  id: string;
  status: 'nominating' | 'voting' | 'results';
  createdAt: { seconds: number };
}

const statusBadge: Record<ActiveSession['status'], { label: string; className: string }> = {
  nominating: { label: 'Nominating', className: 'bg-orange-500 text-white' },
  voting: { label: 'Voting', className: 'bg-blue-500 text-white' },
  results: { label: 'Results', className: 'bg-green-500 text-white' },
};

export default function Dashboard() {
  const { user, loading } = useAuthContext();
  const [activeSessions, setActiveSessions] = useState<ActiveSession[]>([]);

  useEffect(() => {
    if (!user) return;
    const db = getClientDb();
    const q = query(collection(db, 'sessions'), where('creatorUid', '==', user.uid));
    const unsub = onSnapshot(q, (snap) => {
      const sessions: ActiveSession[] = [];
      snap.docs.forEach((d) => {
        const data = d.data();
        if (data.status !== 'closed') {
          sessions.push({ id: d.id, status: data.status, createdAt: data.createdAt });
        }
      });
      sessions.sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
      setActiveSessions(sessions);
    });
    // Clear on sign-out so the next account never sees this one's sessions.
    return () => {
      unsub();
      setActiveSessions([]);
    };
  }, [user]);

  if (loading) {
    return (
      <main className="p-8">
        <p className="text-brand-muted">Loading…</p>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="max-w-sm mx-auto px-6 py-16 text-center">
        <p className="text-5xl mb-4">🍽️</p>
        <h1 className="text-3xl font-bold tracking-tight mb-2">NomNominate</h1>
        <p className="text-brand-muted mb-8">
          Overengineered restaurant decisions for hangry groups, powered by the Analytic Hierarchy Process.
        </p>
        <button
          onClick={() => signInWithGoogle()}
          className="w-full py-3 px-6 rounded-xl border border-brand-border bg-white font-semibold hover:bg-gray-50 cursor-pointer"
        >
          Sign in with Google
        </button>
      </main>
    );
  }

  const rejoinPath = (s: ActiveSession) => {
    if (s.status === 'nominating') return `/s/${s.id}/nominate`;
    if (s.status === 'voting') return `/s/${s.id}/vote`;
    return `/s/${s.id}/result`;
  };

  async function handleClose(id: string) {
    if (!confirm('Close this NomNomination?')) return;
    const db = getClientDb();
    await updateDoc(doc(db, 'sessions', id), { status: 'closed' });
  }

  return (
    <main className="max-w-2xl mx-auto px-6 py-8">
      <h1 className="text-2xl font-bold mb-1">
        Welcome, {user.displayName ?? user.email}!
      </h1>
      <p className="text-brand-muted mb-6 text-sm">Ready to overengineer your next group lunch?</p>

      {activeSessions.length > 0 && (
        <section className="mb-8">
          <h2 className="text-base font-semibold mb-3">Your active NomNominations</h2>
          <div className="flex flex-col gap-3">
            {activeSessions.map((s) => {
              const badge = statusBadge[s.status];
              const dateStr = s.createdAt
                ? new Date(s.createdAt.seconds * 1000).toLocaleDateString()
                : '—';
              return (
                <div
                  key={s.id}
                  className="p-3.5 border border-brand-border rounded-xl bg-white flex items-center gap-3 flex-wrap"
                >
                  <span className="text-sm text-brand-muted font-mono">#{s.id}</span>
                  <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${badge.className}`}>
                    {badge.label}
                  </span>
                  <span className="text-xs text-gray-400">{dateStr}</span>
                  <div className="ml-auto flex gap-3 items-center flex-wrap">
                    <Link to={rejoinPath(s)} className="text-brand-orange text-sm font-medium hover:underline">
                      Rejoin →
                    </Link>
                    <Link to={`/app/session/${s.id}`} className="text-brand-muted text-sm hover:underline">
                      Control panel
                    </Link>
                    <button
                      onClick={() => handleClose(s.id)}
                      className="text-xs px-2 py-1 rounded-sm border border-brand-border bg-white text-gray-700 cursor-pointer hover:bg-gray-50"
                    >
                      Close
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <div className="flex flex-col gap-3 max-w-xs">
        <Link to="/app/session/new">
          <button className="w-full py-3 px-6 rounded-xl bg-brand-orange text-white font-bold cursor-pointer hover:bg-orange-600 transition-colors">
            Start a NomNomination
          </button>
        </Link>

        <Link to="/app/standard-options" className="text-brand-orange text-sm font-medium hover:underline">
          Manage your restaurants →
        </Link>

        <button
          onClick={() => signOut()}
          className="mt-2 py-2 px-4 rounded-lg border border-brand-border bg-white text-sm cursor-pointer hover:bg-gray-50"
        >
          Sign out
        </button>
      </div>
    </main>
  );
}
