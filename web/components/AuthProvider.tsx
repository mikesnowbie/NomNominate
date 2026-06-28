'use client';

import React, { createContext, useContext } from 'react';
import { useAuth, type AuthState } from '@/lib/auth';

const AuthContext = createContext<AuthState>({ user: null, loading: true });

export function useAuthContext(): AuthState {
  return useContext(AuthContext);
}

export default function AuthProvider({ children }: { children: React.ReactNode }) {
  const auth = useAuth();
  return <AuthContext.Provider value={auth}>{children}</AuthContext.Provider>;
}
