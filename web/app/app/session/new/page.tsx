'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthContext } from '@/components/AuthProvider';
import { createSession } from '@/lib/sessions';

export default function NewSessionPage() {
  const { user, loading } = useAuthContext();
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/app');
    }
  }, [user, loading, router]);

  async function handleCreate() {
    if (!user) return;
    setCreating(true);
    setError(null);
    try {
      const nickname =
        user.displayName?.trim() || user.email?.split('@')[0] || 'Host';
      const sessionId = await createSession(user.uid, nickname);

      // Save join info to localStorage so the creator can rejoin like a participant
      localStorage.setItem(
        `nomnominate_session_${sessionId}`,
        JSON.stringify({ sessionId, participantId: user.uid, nickname })
      );

      router.push(`/app/session/${sessionId}`);
    } catch (err) {
      console.error('Failed to create NomNomination', err);
      setError('Something went wrong. Please try again.');
      setCreating(false);
    }
  }

  if (loading || !user) {
    return (
      <main style={{ padding: '2rem' }}>
        <p>Loading…</p>
      </main>
    );
  }

  return (
    <main style={{ padding: '2rem', maxWidth: '480px' }}>
      <h1 style={{ marginBottom: '0.5rem' }}>Start a new NomNomination</h1>
      <p style={{ color: '#555', marginBottom: '1.5rem' }}>
        Create a NomNomination and share the link with your group so they can nominate
        their favourite spots.
      </p>

      {error && (
        <p style={{ color: '#c00', marginBottom: '1rem' }}>{error}</p>
      )}

      <button
        onClick={handleCreate}
        disabled={creating}
        style={{
          padding: '0.75rem 1.5rem',
          fontSize: '1rem',
          cursor: creating ? 'not-allowed' : 'pointer',
          borderRadius: '6px',
          border: 'none',
          background: creating ? '#ccc' : '#f97316',
          color: '#fff',
        }}
      >
        {creating ? 'Creating…' : 'Create NomNomination'}
      </button>
    </main>
  );
}
