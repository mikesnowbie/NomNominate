import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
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
import { getClientAuth, getClientDb } from '@/lib/firebase';
import { getStoredSession, setStoredSession } from '@/lib/storage';

/** Restores the stored session from this person's participant record, if they have one. */
async function restoreParticipant(sessionId: string, uid: string): Promise<boolean> {
  const snap = await getDoc(doc(getClientDb(), 'sessions', sessionId, 'participants', uid));
  if (!snap.exists()) return false;
  setStoredSession({ sessionId, participantId: uid, nickname: snap.data().nickname });
  return true;
}

export default function Join() {
  const params = useParams<{ sessionId: string }>();
  const sessionId = params.sessionId ?? '';
  const navigate = useNavigate();

  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [nickname, setNickname] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [checkedUid, setCheckedUid] = useState<string | null>(null);

  // 1. Sign in anonymously
  useEffect(() => {
    const auth = getClientAuth();
    const unsub = onAuthStateChanged(auth, async (u) => {
      if (u) {
        setAuthUser(u);
        setAuthReady(true);
      } else {
        try {
          await signInAnonymously(auth);
        } catch (err) {
          console.error('Anonymous sign-in failed', err);
          setAuthReady(true);
        }
      }
    });
    return unsub;
  }, []);

  // 2. Once auth is ready, send anyone who already joined back to their place.
  // The browser may have lost its stored session, or this may be the host on
  // another device, so the participant record decides, not localStorage alone.
  useEffect(() => {
    if (!authUser) return;
    const { uid } = authUser;
    const resume = () => navigate(`/s/${sessionId}/nominate`, { replace: true });

    if (getStoredSession(sessionId)?.participantId === uid) {
      resume();
      return;
    }

    let cancelled = false;
    restoreParticipant(sessionId, uid)
      .catch(() => false) // Show the form; handleJoin checks again before writing.
      .then((restored) => {
        if (cancelled) return;
        if (restored) resume();
        else setCheckedUid(uid);
      });
    return () => {
      cancelled = true;
    };
  }, [authUser, sessionId, navigate]);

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

      const sessionSnap = await getDoc(doc(db, 'sessions', sessionId));
      if (!sessionSnap.exists()) {
        setError('NomNomination not found. Check your link and try again.');
        setJoining(false);
        return;
      }

      // Late joiner: redirect to the correct phase without creating a participant doc
      const sessionStatus = sessionSnap.data()?.status as string;
      if (sessionStatus === 'results') {
        navigate(`/s/${sessionId}/result`, { replace: true });
        return;
      }
      if (sessionStatus === 'closed') {
        setError('This NomNomination is closed.');
        setJoining(false);
        return;
      }

      // Never overwrite an existing record: it holds this person's progress.
      if (await restoreParticipant(sessionId, authUser.uid)) {
        navigate(`/s/${sessionId}/nominate`, { replace: true });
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
        setError('That nickname is already taken. Pick another!');
        setJoining(false);
        return;
      }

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

      setStoredSession({
        sessionId,
        participantId: authUser.uid,
        nickname: trimmed,
      });

      // Late joiner during voting goes straight to the vote page
      if (sessionStatus === 'voting') {
        navigate(`/s/${sessionId}/vote`);
      } else {
        navigate(`/s/${sessionId}/nominate`);
      }
    } catch (err) {
      console.error('Join failed', err);
      setError('Something went wrong. Please try again.');
      setJoining(false);
    }
  }

  if (!authReady || (authUser && checkedUid !== authUser.uid)) {
    return (
      <main className="p-8">
        <p className="text-brand-muted">Connecting…</p>
      </main>
    );
  }

  return (
    <main className="max-w-sm mx-auto px-6 py-10">
      <div className="mb-8 text-center">
        <p className="text-5xl mb-2">🍽️</p>
        <h1 className="text-2xl font-bold tracking-tight">NomNominate</h1>
        <p className="text-brand-muted text-sm mt-1">
          Overengineered restaurant decisions for hangry groups.
        </p>
      </div>

      <h2 className="text-lg font-semibold mb-1">Join the group</h2>
      <p className="text-brand-muted mb-6 text-sm">
        Pick a nickname to join this NomNomination.
      </p>

      <form onSubmit={handleJoin} className="flex flex-col gap-4">
        <div>
          <label htmlFor="nickname" className="block mb-1 font-semibold text-sm">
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
            className="w-full px-3 py-2 text-base rounded-lg border border-brand-border bg-white focus:outline-hidden focus:ring-2 focus:ring-brand-orange"
          />
        </div>

        {error && <p className="text-red-600 text-sm">{error}</p>}

        <button
          type="submit"
          disabled={joining}
          className={`w-full py-3 rounded-xl font-bold text-white transition-colors ${
            joining
              ? 'bg-gray-300 cursor-not-allowed'
              : 'bg-brand-orange hover:bg-orange-600 cursor-pointer'
          }`}
        >
          {joining ? 'Joining…' : 'Join'}
        </button>
      </form>
    </main>
  );
}
