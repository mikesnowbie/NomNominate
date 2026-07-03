import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  doc,
  onSnapshot,
  updateDoc,
  arrayUnion,
  arrayRemove,
  Timestamp,
} from 'firebase/firestore';
import { getClientDb } from '@/lib/firebase';
import { useAuthContext } from '@/components/AuthProvider';

interface StandardOption {
  id: string;
  name: string;
  emoji?: string;
  addedAt: Timestamp;
}

export default function StandardOptions() {
  const { user, loading } = useAuthContext();
  const navigate = useNavigate();

  const [options, setOptions] = useState<StandardOption[]>([]);
  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!loading && !user) navigate('/app', { replace: true });
  }, [loading, user, navigate]);

  useEffect(() => {
    if (!user) return;
    const db = getClientDb();
    const userRef = doc(db, 'users', user.uid);
    const unsub = onSnapshot(userRef, (snap) => {
      const data = snap.data();
      if (data && Array.isArray(data.standardOptions)) {
        setOptions(data.standardOptions as StandardOption[]);
      }
    });
    return unsub;
  }, [user]);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !name.trim()) return;
    setSubmitting(true);
    const db = getClientDb();
    const userRef = doc(db, 'users', user.uid);
    const newOption: StandardOption = {
      id: crypto.randomUUID(),
      name: name.trim(),
      ...(emoji.trim() ? { emoji: emoji.trim() } : {}),
      addedAt: Timestamp.now(),
    };
    await updateDoc(userRef, { standardOptions: arrayUnion(newOption) });
    setName('');
    setEmoji('');
    setSubmitting(false);
  }

  async function handleDelete(option: StandardOption) {
    if (!user) return;
    const db = getClientDb();
    const userRef = doc(db, 'users', user.uid);
    await updateDoc(userRef, { standardOptions: arrayRemove(option) });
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
      <h1 className="text-2xl font-bold mb-1">Your Restaurants</h1>
      <p className="text-brand-muted mb-6 text-sm">
        These are your standard options — restaurants you often nominate.
      </p>

      <form onSubmit={handleAdd} className="flex gap-2 mb-6 flex-wrap">
        <input
          type="text"
          placeholder="Restaurant name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          className="flex-1 min-w-40 px-3 py-2 text-base rounded-lg border border-brand-border focus:outline-none focus:ring-2 focus:ring-brand-orange"
        />
        <input
          type="text"
          placeholder="Emoji"
          value={emoji}
          onChange={(e) => setEmoji(e.target.value)}
          maxLength={4}
          className="w-24 px-3 py-2 text-base rounded-lg border border-brand-border focus:outline-none focus:ring-2 focus:ring-brand-orange"
        />
        <button
          type="submit"
          disabled={submitting || !name.trim()}
          className={`px-4 py-2 rounded-lg font-semibold text-white ${
            submitting || !name.trim()
              ? 'bg-gray-300 cursor-not-allowed'
              : 'bg-brand-orange hover:bg-orange-600 cursor-pointer'
          }`}
        >
          Add
        </button>
      </form>

      {options.length === 0 ? (
        <p className="text-gray-400 text-sm">No restaurants yet. Add one above!</p>
      ) : (
        <ul className="list-none p-0 m-0">
          {options.map((opt) => (
            <li
              key={opt.id}
              className="flex items-center justify-between py-2.5 border-b border-gray-100"
            >
              <span className="text-base">
                {opt.emoji ? `${opt.emoji} ` : ''}{opt.name}
              </span>
              <button
                onClick={() => handleDelete(opt)}
                className="bg-transparent border-none text-red-500 cursor-pointer text-sm px-2 py-1 hover:text-red-700"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-8">
        <Link to="/app" className="text-brand-orange hover:underline text-sm">
          ← Back to dashboard
        </Link>
      </div>
    </main>
  );
}
