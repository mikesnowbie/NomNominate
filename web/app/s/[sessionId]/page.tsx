'use client';

import { useEffect, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import {
  signInAnonymously,
  onAuthStateChanged,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  setDoc,
  query,
  collection,
  where,
  getDocs,
  serverTimestamp,
} from 'firebase/firestore';
import { getClientAuth } from '@/lib/firebase';
import { getClientDb } from '@/lib/firebase';

const STORAGE_KEY_PREFIX = 'nomnominate_session_';

function storageKey(sessionId: string) {
  return `${STORAGE_KEY_PREFIX}${sessionId}`;
}

interface StoredSession {
  sessionId: string;
  participantId: string;
  nickname: string;
}

export default function JoinPage() {
  const params = useParams<{ sessionId: string }>();
  const sessionId = params.sessionId;
  const router = useRouter();

  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [nickname, setNickname] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  // 1. Sign in anonymously, then check localStorage for existing session join
  useEffect(() => {
    const auth = getClientAuth();
    const unsub = onAuthStateChanged(auth, async (u) => {
      if (u) {
        setAuthUser(u);
        setAuthReady(true);
      } else {
        try {
          await signInAnonymously(auth);
          // onAuthStateChanged will fire again with the new user
        } catch (err) {
          console.error('Anonymous sign-in failed', err);
          setAuthReady(true);
        }
      }
    });
    return unsub;
  }, []);

  // 2. Once auth is ready, check localStorage for a prior join
  useEffect(() => {
    if (!authReady || !authUser) return;
    try {
      const stored = localStorage.getItem(storageKey(sessionId));
      if (stored) {
        const parsed: StoredSession = JSON.parse(stored);
        if (parsed.sessionId === sessionId && parsed.participantId === authUser.uid) {
          // Already joined — go straight to nominate
          router.replace(`/s/${sessionId}/nominate`);
          return;
        }
      }
    } catch {
      // Ignore parse errors
    }
  }, [authReady, authUser, sessionId, router]);

  async function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    if (!authUser) return;

    const trimmed = nickname.trim();
    if (!trimmed) {
      setError('Please enter a nickname.');
      return;
    }
    if (trimmed.length > 20) {
      setError('Nickname must be 20 characters or fewer.');
      return;
    }

    setJoining(true);
    setError(null);

    try {
      const db = getClientDb();

      // Check if session exists
      const sessionSnap = await getDoc(doc(db, 'sessions', sessionId));
      if (!sessionSnap.exists()) {
        setError('NomNomination not found. Check your link and try again.');
        setJoining(false);
        return;
      }

      // Check nickname uniqueness (case-insensitive)
      const lowerNickname = trimmed.toLowerCase();
      const q = query(
        collection(db, 'sessions', sessionId, 'participants'),
        where('nicknameLower', '==', lowerNickname)
      );
      const snap = await getDocs(q);
      if (!snap.empty) {
        // Allow the same uid to re-use its own nickname (handles page refresh)
        const isSelf = snap.docs.some((d) => d.id === authUser.uid);
        if (!isSelf) {
          setError('That nickname is already taken. Pick another!');
          setJoining(false);
          return;
        }
      }

      // Create or update participant doc
      await setDoc(
        doc(db, 'sessions', sessionId, 'participants', authUser.uid),
        {
          nickname: trimmed,
          nicknameLower: lowerNickname,
          joinedAt: serverTimestamp(),
          lastSeen: serverTimestamp(),
          nominationsSubmitted: false,
          votesSubmitted: false,
          isCreator: false,
        }
      );

      // Persist join to localStorage for rejoin detection
      const stored: StoredSession = {
        sessionId,
        participantId: authUser.uid,
        nickname: trimmed,
      };
      localStorage.setItem(storageKey(sessionId), JSON.stringify(stored));

      router.push(`/s/${sessionId}/nominate`);
    } catch (err) {
      console.error('Join failed', err);
      setError('Something went wrong. Please try again.');
      setJoining(false);
    }
  }

  if (!authReady) {
    return (
      <main style={{ padding: '2rem' }}>
        <p>Connecting…</p>
      </main>
    );
  }

  return (
    <main style={{ padding: '2rem', maxWidth: '400px' }}>
      <h1 style={{ marginBottom: '0.5rem' }}>Join the group</h1>
      <p style={{ color: '#555', marginBottom: '1.5rem' }}>
        Pick a nickname to join this NomNomination.
      </p>

      <form onSubmit={handleJoin} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div>
          <label
            htmlFor="nickname"
            style={{ display: 'block', marginBottom: '0.4rem', fontWeight: 600, fontSize: '0.95rem' }}
          >
            Your nickname
          </label>
          <input
            id="nickname"
            type="text"
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            maxLength={20}
            placeholder="e.g. TacoLover"
            autoFocus
            style={{
              width: '100%',
              padding: '0.6rem 0.75rem',
              fontSize: '1rem',
              borderRadius: '6px',
              border: '1px solid #d1d5db',
              boxSizing: 'border-box',
            }}
          />
        </div>

        {error && (
          <p style={{ color: '#c00', margin: 0, fontSize: '0.9rem' }}>{error}</p>
        )}

        <button
          type="submit"
          disabled={joining}
          style={{
            padding: '0.75rem',
            fontSize: '1rem',
            cursor: joining ? 'not-allowed' : 'pointer',
            borderRadius: '6px',
            border: 'none',
            background: joining ? '#ccc' : '#f97316',
            color: '#fff',
            fontWeight: 600,
          }}
        >
          {joining ? 'Joining…' : 'Join'}
        </button>
      </form>
    </main>
  );
}
