'use client';

import { useEffect, useState } from 'react';
import { signInAnonymously } from 'firebase/auth';
import { getClientAuth } from '@/lib/firebase';

// Playwright uses this page to establish an anonymous Firebase auth session
// before navigating to protected app pages.
export default function E2eSigninPage() {
  const [status, setStatus] = useState<'pending' | 'done' | 'error'>('pending');

  useEffect(() => {
    signInAnonymously(getClientAuth())
      .then(() => setStatus('done'))
      .catch(() => setStatus('error'));
  }, []);

  return (
    <main style={{ padding: '1rem', fontFamily: 'monospace' }}>
      <span data-testid="auth-status">{status}</span>
    </main>
  );
}
