import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { api, ApiError, setToken, type SessionUser } from './api';

const KEY = 'rebound_token';

async function loadToken(): Promise<string | null> {
  if (Platform.OS === 'web') {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
  }
  return await SecureStore.getItemAsync(KEY).catch(() => null);
}

async function saveToken(t: string | null): Promise<void> {
  if (Platform.OS === 'web') {
    if (t) localStorage.setItem(KEY, t);
    else localStorage.removeItem(KEY);
    return;
  }
  if (t) await SecureStore.setItemAsync(KEY, t);
  else await SecureStore.deleteItemAsync(KEY).catch(() => {});
}

type AuthContextValue = {
  user: SessionUser | null;
  loading: boolean;
  signIn: (token: string, user: SessionUser) => Promise<void>;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
  signOutEverywhere: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const t = await loadToken();
      if (t) {
        setToken(t);
        try {
          const { user } = await api.me();
          if (!cancelled) setUser(user);
        } catch (e) {
          // A network drop must not sign the student out. Only the server saying
          // "this token is not valid" clears the saved token.
          if (e instanceof ApiError && e.status === 401) {
            setToken(null);
            await saveToken(null);
          }
        }
      }
      if (!cancelled) setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const signIn = useCallback(async (token: string, u: SessionUser) => {
    setToken(token);
    await saveToken(token);
    setUser(u);
  }, []);

  const refresh = useCallback(async () => {
    const { user } = await api.me();
    setUser(user);
  }, []);

  const signOut = useCallback(async () => {
    setToken(null);
    await saveToken(null);
    setUser(null);
  }, []);

  // Every other device loses its token. This one keeps a fresh one.
  const signOutEverywhere = useCallback(async () => {
    const { token } = await api.logoutAll();
    setToken(token);
    await saveToken(token);
  }, []);

  const value = useMemo(
    () => ({ user, loading, signIn, refresh, signOut, signOutEverywhere }),
    [user, loading, signIn, refresh, signOut, signOutEverywhere]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
