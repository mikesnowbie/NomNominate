'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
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

export default function CreatorDashboard() {
  const { user, loading } = useAuthContext();
  const [activeSessions, setActiveSessions] = useState<ActiveSession[]>([]);

  useEffect(() => {
    if (!user) {
      setActiveSessions([]);
      return;
    }
    const db = getClientDb();
    const q = query(
      collection(db, 'sessions'),
      where('creatorUid', '==', user.uid)
    );
    const unsub = onSnapshot(q, (snap) => {
      const sessions: ActiveSession[] = [];
      snap.docs.forEach((d) => {
        const data = d.data();
        if (data.status !== 'closed') {
          sessions.push({
            id: d.id,
            status: data.status as ActiveSession['status'],
            createdAt: data.createdAt,
          });
        }
      });
      // Sort newest first
      sessions.sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
      setActiveSessions(sessions);
    });
    return unsub;
  }, [user]);

  if (loading) {
    return (
      <main style={{ padding: '2rem' }}>
        <p>Loading…</p>
      </main>
    );
  }

  if (!user) {
    return (
      <main style={{ padding: '2rem' }}>
        <h1>NomNominate</h1>
        <p>Sign in to start and manage group restaurant NomNominations.</p>
        <button
          onClick={() => signInWithGoogle()}
          style={{
            marginTop: '1rem',
            padding: '0.75rem 1.5rem',
            fontSize: '1rem',
            cursor: 'pointer',
            borderRadius: '6px',
            border: '1px solid #ccc',
            background: '#fff',
          }}
        >
          Sign in with Google
        </button>
      </main>
    );
  }

  const statusBadge: Record<ActiveSession['status'], { label: string; color: string }> = {
    nominating: { label: 'Nominating', color: '#f97316' },
    voting: { label: 'Voting', color: '#3b82f6' },
    results: { label: 'Results', color: '#22c55e' },
  };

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
    <main style={{ padding: '2rem' }}>
      <h1>Welcome, {user.displayName ?? user.email}!</h1>

      {activeSessions.length > 0 && (
        <section style={{ marginTop: '1.5rem', marginBottom: '2rem', maxWidth: '560px' }}>
          <h2 style={{ fontSize: '1.1rem', fontWeight: 600, marginBottom: '1rem' }}>
            Your active NomNominations
          </h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {activeSessions.map((s) => {
              const badge = statusBadge[s.status];
              const dateStr = s.createdAt
                ? new Date(s.createdAt.seconds * 1000).toLocaleDateString()
                : '—';
              return (
                <div
                  key={s.id}
                  style={{
                    padding: '0.875rem 1rem',
                    border: '1px solid #e5e7eb',
                    borderRadius: '8px',
                    background: '#fafafa',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.75rem',
                    flexWrap: 'wrap',
                  }}
                >
                  <span style={{ fontSize: '0.85rem', color: '#6b7280', fontFamily: 'monospace' }}>
                    #{s.id}
                  </span>
                  <span
                    style={{
                      padding: '0.2rem 0.6rem',
                      borderRadius: '999px',
                      background: badge.color,
                      color: '#fff',
                      fontSize: '0.75rem',
                      fontWeight: 600,
                    }}
                  >
                    {badge.label}
                  </span>
                  <span style={{ fontSize: '0.8rem', color: '#9ca3af' }}>{dateStr}</span>
                  <div style={{ marginLeft: 'auto', display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    <a href={rejoinPath(s)} style={{ color: '#f97316', fontSize: '0.9rem', fontWeight: 500 }}>
                      Rejoin →
                    </a>
                    <a href={`/app/session/${s.id}`} style={{ color: '#6b7280', fontSize: '0.9rem' }}>
                      Control panel
                    </a>
                    <button
                      onClick={() => handleClose(s.id)}
                      style={{
                        fontSize: '0.8rem',
                        padding: '0.25rem 0.6rem',
                        borderRadius: '4px',
                        border: '1px solid #d1d5db',
                        background: '#fff',
                        color: '#374151',
                        cursor: 'pointer',
                      }}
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

      <div style={{ marginTop: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem', maxWidth: '320px' }}>
        <Link href="/app/session/new">
          <button
            style={{
              width: '100%',
              padding: '0.75rem 1.5rem',
              fontSize: '1rem',
              cursor: 'pointer',
              borderRadius: '6px',
              border: 'none',
              background: '#f97316',
              color: '#fff',
            }}
          >
            Start a NomNomination
          </button>
        </Link>

        <Link
          href="/app/standard-options"
          style={{ color: '#f97316', textDecoration: 'underline', fontSize: '1rem' }}
        >
          Manage your restaurants →
        </Link>

        <button
          onClick={() => signOut()}
          style={{
            marginTop: '1rem',
            padding: '0.5rem 1rem',
            fontSize: '0.9rem',
            cursor: 'pointer',
            borderRadius: '6px',
            border: '1px solid #ccc',
            background: '#fff',
          }}
        >
          Sign out
        </button>
      </div>
    </main>
  );
}
