import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthContext } from '@/components/AuthProvider';
import { createSession, MAX_SESSIONS_PER_DAY, SessionLimitError } from '@/lib/sessions';
import { setStoredSession } from '@/lib/storage';

export default function SessionNew() {
  const { user, loading } = useAuthContext();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !user) {
      navigate('/app', { replace: true });
    }
  }, [user, loading, navigate]);

  async function handleCreate() {
    if (!user) return;
    setCreating(true);
    setError(null);
    try {
      const nickname = user.displayName?.trim() || user.email?.split('@')[0] || 'Host';
      const sessionId = await createSession(user.uid, nickname);

      setStoredSession({ sessionId, participantId: user.uid, nickname });

      navigate(`/app/session/${sessionId}`);
    } catch (err) {
      console.error('Failed to create NomNomination', err);
      setError(
        err instanceof SessionLimitError
          ? `You've started ${MAX_SESSIONS_PER_DAY} NomNominations in a day, which is the limit. You can start another after ${err.retryAt.toLocaleString([], { weekday: 'long', hour: 'numeric', minute: '2-digit' })}.`
          : 'Something went wrong. Please try again.'
      );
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
