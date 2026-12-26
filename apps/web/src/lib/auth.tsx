'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest, type AuthUser, type DietType } from './api';

interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  loading: boolean;
  setSession: (token: string, user: AuthUser) => void;
  refreshUser: () => Promise<void>;
  createDemoSession: (opts?: { diet?: DietType; allergens?: string[]; city?: string; budget?: number }) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const TOKEN_KEY = 'twiggy_genie_jwt';

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const loadUser = useCallback(async (jwt: string) => {
    try {
      const data = await apiRequest<{ user: AuthUser }>('/api/auth/me', { token: jwt });
      setToken(jwt);
      setUser(data.user);
    } catch {
      localStorage.removeItem(TOKEN_KEY);
      setToken(null);
      setUser(null);
    }
  }, []);

  useEffect(() => {
    const saved = localStorage.getItem(TOKEN_KEY);
    if (saved) {
      loadUser(saved).finally(() => setLoading(false));
    } else {
      setLoading(false);
    }
  }, [loadUser]);

  const setSession = useCallback((jwt: string, nextUser: AuthUser) => {
    localStorage.setItem(TOKEN_KEY, jwt);
    setToken(jwt);
    setUser(nextUser);
  }, []);

  const refreshUser = useCallback(async () => {
    if (!token) return;
    await loadUser(token);
  }, [token, loadUser]);

  const createDemoSession = useCallback(
    async (opts?: { diet?: DietType; allergens?: string[]; city?: string; budget?: number }) => {
      const { token: freshToken } = await apiRequest<{ token: string }>('/api/eval/token', {
        method: 'POST',
        body: {
          diet: opts?.diet ?? 'veg',
          allergens: opts?.allergens ?? ['peanut'],
          city: opts?.city ?? 'Bengaluru',
          budget: opts?.budget ?? 500,
        },
      });
      await loadUser(freshToken);
      localStorage.setItem(TOKEN_KEY, freshToken);
    },
    [loadUser],
  );

  const logout = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    setToken(null);
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, token, loading, setSession, refreshUser, createDemoSession, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
