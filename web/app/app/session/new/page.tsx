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
      const nickname = user.displayName?.trim() || user.email?.split('@')[0] || 'Host';
      const sessionId = await createSession(user.uid, nickname);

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
      <main className="p-8">
        <p className="text-brand-muted">Loading…</p>
      </main>
    );
  }

  return (
    <main className="max-w-lg mx-auto px-6 py-8">
      <h1 className="text-2xl font-bold mb-2">Start a new NomNomination</h1>
      <p className="text-brand-muted mb-6">
        Create a NomNomination and share the link with your group so they can nominate
        their favourite spots.
      </p>

      {error && <p className="text-red-600 mb-4 text-sm">{error}</p>}

      <button
        onClick={handleCreate}
        disabled={creating}
        className={`py-3 px-6 rounded-xl font-bold text-white transition-colors ${
          creating
            ? 'bg-gray-300 cursor-not-allowed'
            : 'bg-brand-orange hover:bg-orange-600 cursor-pointer'
        }`}
      >
        {creating ? 'Creating…' : 'Create NomNomination'}
      </button>
    </main>
  );
}
