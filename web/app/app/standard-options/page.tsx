'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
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

export default function StandardOptionsPage() {
  const { user, loading } = useAuthContext();
  const router = useRouter();

  const [options, setOptions] = useState<StandardOption[]>([]);
  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Redirect if not signed in once loading is done
  useEffect(() => {
    if (!loading && !user) {
      router.replace('/app');
    }
  }, [loading, user, router]);

  // Real-time listener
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
    await updateDoc(userRef, {
      standardOptions: arrayUnion(newOption),
    });
    setName('');
    setEmoji('');
    setSubmitting(false);
  }

  async function handleDelete(option: StandardOption) {
    if (!user) return;
    const db = getClientDb();
    const userRef = doc(db, 'users', user.uid);
    await updateDoc(userRef, {
      standardOptions: arrayRemove(option),
    });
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
      <h1>Your Restaurants</h1>
      <p style={{ color: '#666', marginBottom: '1.5rem' }}>
        These are your standard options — restaurants you often nominate.
      </p>

      <form onSubmit={handleAdd} style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.5rem', flexWrap: 'wrap' }}>
        <input
          type="text"
          placeholder="Restaurant name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          style={{ flex: '1 1 160px', padding: '0.5rem 0.75rem', fontSize: '1rem', borderRadius: '6px', border: '1px solid #ccc' }}
        />
        <input
          type="text"
          placeholder="Emoji (optional)"
          value={emoji}
          onChange={(e) => setEmoji(e.target.value)}
          maxLength={4}
          style={{ width: '100px', padding: '0.5rem 0.75rem', fontSize: '1rem', borderRadius: '6px', border: '1px solid #ccc' }}
        />
        <button
          type="submit"
          disabled={submitting || !name.trim()}
          style={{
            padding: '0.5rem 1rem',
            fontSize: '1rem',
            borderRadius: '6px',
            border: 'none',
            background: '#f97316',
            color: '#fff',
            cursor: submitting ? 'not-allowed' : 'pointer',
            opacity: submitting ? 0.7 : 1,
          }}
        >
          Add
        </button>
      </form>

      {options.length === 0 ? (
        <p style={{ color: '#999' }}>No restaurants yet. Add one above!</p>
      ) : (
        <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
          {options.map((opt) => (
            <li
              key={opt.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '0.6rem 0',
                borderBottom: '1px solid #eee',
              }}
            >
              <span style={{ fontSize: '1rem' }}>
                {opt.emoji ? `${opt.emoji} ` : ''}{opt.name}
              </span>
              <button
                onClick={() => handleDelete(opt)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#c00',
                  cursor: 'pointer',
                  fontSize: '0.85rem',
                  padding: '0.25rem 0.5rem',
                }}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      <div style={{ marginTop: '2rem' }}>
        <a href="/app" style={{ color: '#f97316', textDecoration: 'underline' }}>
          ← Back to dashboard
        </a>
      </div>
    </main>
  );
}
