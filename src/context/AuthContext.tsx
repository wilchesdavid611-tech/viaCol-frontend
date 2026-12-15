import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  checkBackendHealth,
  clearStoredTokens,
  getBackendHealth,
  getConnectionMode,
  getStoredToken,
  getUserProfile,
  loginJson,
  registerUser,
  setStoredToken,
  subscribeBackendHealth,
  subscribeConnectionMode,
  subscribeSessionExpired,
  updateUserFavorites,
  type BackendConnectionMode,
} from '../services/api';
import type { BackendHealthStatus, UserProfile, UserRole } from '../types/viacol';
import { applyRoleThemeToDocument } from '../utils/roleTheme';

const USER_STORAGE_KEY = 'viacol_user_profile';

const GUEST_USER: UserProfile = {
  id: 'guest',
  username: 'invitado',
  full_name: 'Viajero Invitado',
  role: 'invitado',
  favorite_stops: ['STOP-MOSQ-01'],
  push_alerts_enabled: false,
};

export type AuthNoticeKind = 'manual_logout' | 'session_expired';

export interface AuthNotice {
  id: number;
  kind: AuthNoticeKind;
}

const STALE_SESSION_FLAGS = [
  'viacol_session_expired',
  'viacol_logout_notice',
  'session_expired',
];

function cleanupPersistedAuthFlags(): void {
  if (typeof window === 'undefined') return;
  try {
    for (const key of STALE_SESSION_FLAGS) {
      window.sessionStorage.removeItem(key);
      window.localStorage.removeItem(key);
    }
    const url = new URL(window.location.href);
    let changed = false;
    for (const param of ['session_expired', 'expired', 'logout', 'reason']) {
      if (url.searchParams.has(param)) {
        url.searchParams.delete(param);
        changed = true;
      }
    }
    if (changed) {
      window.history.replaceState({}, document.title, url.pathname + url.search + url.hash);
    }
  } catch {
    // Ignore storage/history security errors in restricted environments
  }
}

interface AuthContextValue {
  user: UserProfile | null;
  token: string | null;
  isAuthenticated: boolean;
  isGuest: boolean;
  hydratingProfile: boolean;
  connectionMode: BackendConnectionMode;
  backendHealth: BackendHealthStatus;
  authNotice: AuthNotice | null;
  clearAuthNotice: () => void;
  sessionExpiredMessage: string | null;
  clearSessionExpiredMessage: () => void;
  refreshBackendHealth: (language?: 'es' | 'en') => Promise<BackendHealthStatus>;
  refreshProfile: () => Promise<UserProfile | null>;
  login: (username: string, password: string) => Promise<UserProfile>;
  register: (payload: {
    full_name: string;
    username: string;
    password: string;
    role: UserRole;
    document_id?: string;
    email?: string;
  }) => Promise<UserProfile>;
  enterAsGuest: () => void;
  logout: () => void;
  toggleFavoriteStop: (stopId: string) => Promise<void>;
  setPushAlerts: (enabled: boolean) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function loadStoredUser(): UserProfile | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(USER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UserProfile;
    // Never restore a non-guest cached user without an actual JWT token
    if (parsed.role !== 'invitado' && !getStoredToken()) {
      window.localStorage.removeItem(USER_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(() => loadStoredUser());
  const [token, setToken] = useState<string | null>(() => getStoredToken());
  const [hydratingProfile, setHydratingProfile] = useState<boolean>(() =>
    Boolean(getStoredToken())
  );
  const [connectionMode, setConnectionMode] = useState<BackendConnectionMode>(() =>
    getConnectionMode()
  );
  const [backendHealth, setBackendHealth] = useState<BackendHealthStatus>(() =>
    getBackendHealth()
  );
  const [authNotice, setAuthNotice] = useState<AuthNotice | null>(null);
  const [sessionExpiredMessage, setSessionExpiredMessage] = useState<string | null>(null);

  const persistSession = useCallback(
    (nextUser: UserProfile | null, nextToken: string | null, nextRefresh?: string | null) => {
      setUser(nextUser);
      setToken(nextToken);
      if (nextToken === null) {
        clearStoredTokens();
      } else {
        setStoredToken(nextToken, nextRefresh);
      }
      if (typeof window !== 'undefined') {
        if (nextUser) {
          window.localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(nextUser));
        } else {
          window.localStorage.removeItem(USER_STORAGE_KEY);
        }
      }
    },
    []
  );

  // Synchronize RBAC CSS theme variables on documentElement whenever role changes (login, restore, guest, logout)
  useEffect(() => {
    applyRoleThemeToDocument(user?.role ?? 'pasajero_registrado');
  }, [user?.role]);

  // Subscribe to backend connectivity, health status (GET /), and 401 session expiration events
  useEffect(() => {
    const unsubMode = subscribeConnectionMode(setConnectionMode);
    const unsubHealth = subscribeBackendHealth(setBackendHealth);
    const unsubExpired = subscribeSessionExpired((reason) => {
      persistSession(null, null);
      cleanupPersistedAuthFlags();
      setAuthNotice({ id: Date.now(), kind: 'session_expired' });
      setSessionExpiredMessage(
        reason || 'Tu sesión ha expirado por seguridad. Inicia sesión nuevamente.'
      );
    });
    return () => {
      unsubMode();
      unsubHealth();
      unsubExpired();
    };
  }, [persistSession]);

  // On mount: probe FastAPI GET / health and hydrate real user from GET /usuarios/perfil if JWT exists
  useEffect(() => {
    let active = true;
    checkBackendHealth();

    const existingToken = getStoredToken();
    if (!existingToken) {
      setHydratingProfile(false);
      return () => {
        active = false;
      };
    }

    getUserProfile()
      .then((profile) => {
        if (!active) return;
        persistSession(profile, getStoredToken());
      })
      .catch(() => {
        // If 401 occurred, interceptor already emitted sessionExpired and cleared tokens.
        // If backend is simply offline temporarily, keep existing cached profile.
      })
      .finally(() => {
        if (active) setHydratingProfile(false);
      });

    return () => {
      active = false;
    };
  }, [persistSession]);

  const refreshBackendHealth = useCallback(
    (language?: 'es' | 'en') => checkBackendHealth(language),
    []
  );

  const refreshProfile = useCallback(async (): Promise<UserProfile | null> => {
    const currentToken = getStoredToken();
    if (!currentToken) return null;
    const profile = await getUserProfile();
    persistSession(profile, getStoredToken());
    return profile;
  }, [persistSession]);

  const login = useCallback(
    async (username: string, password: string): Promise<UserProfile> => {
      setAuthNotice(null);
      setSessionExpiredMessage(null);
      cleanupPersistedAuthFlags();
      const res = await loginJson(username, password);
      persistSession(res.user, res.access_token, res.refresh_token ?? null);
      return res.user;
    },
    [persistSession]
  );

  const register = useCallback(
    async (payload: {
      full_name: string;
      username: string;
      password: string;
      role: UserRole;
      document_id?: string;
      email?: string;
    }): Promise<UserProfile> => {
      setAuthNotice(null);
      setSessionExpiredMessage(null);
      cleanupPersistedAuthFlags();
      const res = await registerUser(payload);
      persistSession(res.user, res.access_token, res.refresh_token ?? null);
      return res.user;
    },
    [persistSession]
  );

  const enterAsGuest = useCallback(() => {
    setAuthNotice(null);
    setSessionExpiredMessage(null);
    cleanupPersistedAuthFlags();
    persistSession(GUEST_USER, null);
  }, [persistSession]);

  const logout = useCallback(() => {
    cleanupPersistedAuthFlags();
    setSessionExpiredMessage(null);
    setAuthNotice({ id: Date.now(), kind: 'manual_logout' });
    persistSession(null, null);
  }, [persistSession]);

  const toggleFavoriteStop = useCallback(
    async (stopId: string) => {
      if (!user) return;
      const currentFavs = Array.isArray(user.favorite_stops) ? user.favorite_stops : [];
      const exists = currentFavs.includes(stopId);
      const nextFavs = exists
        ? currentFavs.filter((id) => id !== stopId)
        : [...currentFavs, stopId];

      if (user.role === 'invitado' || !getStoredToken()) {
        persistSession({ ...user, favorite_stops: nextFavs }, null);
        return;
      }

      const updated = await updateUserFavorites(nextFavs, user.push_alerts_enabled);
      const updatedFavs = Array.isArray(updated.favorite_stops) ? updated.favorite_stops : [];
      persistSession(
        {
          ...user,
          ...updated,
          favorite_stops: updatedFavs.length > 0 || exists ? updatedFavs : nextFavs,
        },
        getStoredToken()
      );
    },
    [user, persistSession]
  );

  const setPushAlerts = useCallback(
    async (enabled: boolean) => {
      if (!user) return;
      if (user.role === 'invitado' || !getStoredToken()) {
        persistSession({ ...user, push_alerts_enabled: enabled }, null);
        return;
      }

      const currentFavs = Array.isArray(user.favorite_stops) ? user.favorite_stops : [];
      const updated = await updateUserFavorites(currentFavs, enabled);
      persistSession(
        {
          ...user,
          ...updated,
          push_alerts_enabled: updated.push_alerts_enabled,
        },
        getStoredToken()
      );
    },
    [user, persistSession]
  );

  const clearAuthNotice = useCallback(() => {
    setAuthNotice(null);
    setSessionExpiredMessage(null);
    cleanupPersistedAuthFlags();
  }, []);

  const clearSessionExpiredMessage = clearAuthNotice;

  const value: AuthContextValue = {
    user,
    token,
    isAuthenticated: Boolean(user && user.role !== 'invitado' && token),
    isGuest: user?.role === 'invitado',
    hydratingProfile,
    connectionMode,
    backendHealth,
    authNotice,
    clearAuthNotice,
    sessionExpiredMessage,
    clearSessionExpiredMessage,
    refreshBackendHealth,
    refreshProfile,
    login,
    register,
    enterAsGuest,
    logout,
    toggleFavoriteStop,
    setPushAlerts,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth debe usarse dentro de AuthProvider');
  }
  return ctx;
}
