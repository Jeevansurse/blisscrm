import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { ApiError, apiRequest } from '../lib/api';
import { UserProfile } from '../types';

const AUTH_TOKEN_KEY = 'bliss_crm_auth_token_v1';
const AUTH_USER_KEY = 'bliss_crm_auth_user_v1';
const OFFLINE_CACHE_KEY = 'bliss_crm_offline_cache_v1';

interface AuthContextValue {
  currentUser: UserProfile | null;
  authLoading: boolean;
  loginBusy: boolean;
  authError: string | null;
  signIn: (identifier: string, password: string) => Promise<boolean>;
  logout: () => Promise<void>;
  getToken: () => string | null;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [loginBusy, setLoginBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const clearStoredSession = useCallback(() => {
    setToken(null);
    setCurrentUser(null);
    try {
      localStorage.removeItem(AUTH_TOKEN_KEY);
      localStorage.removeItem(AUTH_USER_KEY);
      localStorage.removeItem(OFFLINE_CACHE_KEY);
    } catch {
      // Ignore storage errors
    }
  }, []);

  useEffect(() => {
    let active = true;
    const initAuth = async () => {
      let storedToken: string | null = null;
      let storedUser: UserProfile | null = null;
      try {
        storedToken = localStorage.getItem(AUTH_TOKEN_KEY);
        const rawUser = localStorage.getItem(AUTH_USER_KEY);
        storedUser = rawUser ? (JSON.parse(rawUser) as UserProfile) : null;
      } catch {
        storedToken = null;
        storedUser = null;
      }

      if (!storedToken) {
        if (active) setAuthLoading(false);
        return;
      }

      try {
        const res = await apiRequest<{ user: UserProfile }>('/api/auth/me', storedToken);
        if (!active) return;
        setToken(storedToken);
        setCurrentUser(res.user);
        try {
          localStorage.setItem(AUTH_USER_KEY, JSON.stringify(res.user));
        } catch {
          // Ignore storage quota errors
        }
      } catch (err) {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          clearStoredSession();
        } else if (storedUser) {
          // Allow offline cache usage when network is unreachable
          setToken(storedToken);
          setCurrentUser(storedUser);
        } else {
          clearStoredSession();
        }
      } finally {
        if (active) setAuthLoading(false);
      }
    };

    initAuth();
    return () => {
      active = false;
    };
  }, [clearStoredSession]);

  const signIn = async (identifier: string, password: string): Promise<boolean> => {
    setAuthError(null);
    setLoginBusy(true);
    try {
      const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/login', null, {
        method: 'POST',
        body: JSON.stringify({ identifier: identifier.trim(), password }),
      });
      setToken(res.token);
      setCurrentUser(res.user);
      try {
        localStorage.setItem(AUTH_TOKEN_KEY, res.token);
        localStorage.setItem(AUTH_USER_KEY, JSON.stringify(res.user));
      } catch {
        // Ignore storage errors
      }
      return true;
    } catch (err: any) {
      setAuthError(err?.message || 'Sign in failed. Please check your credentials.');
      return false;
    } finally {
      setLoginBusy(false);
    }
  };

  const logout = useCallback(async () => {
    setAuthError(null);
    const activeToken = token;
    clearStoredSession();
    if (activeToken) {
      try {
        await apiRequest('/api/auth/logout', activeToken, { method: 'POST' });
      } catch {
        // Best-effort server logout
      }
    }
  }, [token, clearStoredSession]);

  const getToken = useCallback(() => token, [token]);
  const clearAuthError = useCallback(() => setAuthError(null), []);

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        authLoading,
        loginBusy,
        authError,
        signIn,
        logout,
        getToken,
        clearAuthError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
