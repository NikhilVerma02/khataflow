import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { deleteAllData } from '../../data';
import { unsubscribeFromWebPush } from '../reminders/pushClient';
import {
  authLogin,
  authLogout,
  authLogoutAll,
  authRegister,
  fetchCurrentUser,
  loadSyncConfig,
  runIncrementalSync,
  saveSyncConfig,
  type SyncUser,
} from '../sync/syncClient';

const AUTH_PREF_KEY = 'khataflow.auth.pref.v1';

interface AuthPref {
  localOnly: boolean;
  lastUserId: string | null;
}

function loadAuthPref(): AuthPref {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { localOnly: false, lastUserId: null };
  }
  try {
    const raw = window.localStorage.getItem(AUTH_PREF_KEY);
    if (!raw) return { localOnly: false, lastUserId: null };
    const parsed = JSON.parse(raw) as Partial<AuthPref>;
    return {
      localOnly: Boolean(parsed.localOnly),
      lastUserId: typeof parsed.lastUserId === 'string' ? parsed.lastUserId : null,
    };
  } catch {
    return { localOnly: false, lastUserId: null };
  }
}

function saveAuthPref(pref: AuthPref): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  window.localStorage.setItem(AUTH_PREF_KEY, JSON.stringify(pref));
}

export type AuthStatus = 'loading' | 'unauthenticated' | 'authenticated' | 'local';

interface AuthContextValue {
  status: AuthStatus;
  user: SyncUser | null;
  serverUrl: string;
  signIn: (serverUrl: string, email: string, password: string) => Promise<void>;
  signUp: (serverUrl: string, email: string, password: string, username?: string) => Promise<void>;
  signOut: () => Promise<void>;
  signOutAll: () => Promise<void>;
  continueOffline: () => void;
  openLoginPage: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<SyncUser | null>(null);
  const [serverUrl, setServerUrl] = useState(() => loadSyncConfig().serverUrl);

  useEffect(() => {
    let active = true;
    const pref = loadAuthPref();
    const cfg = loadSyncConfig();
    setServerUrl(cfg.serverUrl);

    if (pref.localOnly) {
      setStatus('local');
      return;
    }

    fetchCurrentUser(cfg.serverUrl)
      .then((current) => {
        if (!active) return;
        if (current) {
          setUser(current);
          setStatus('authenticated');
        } else {
          setStatus('unauthenticated');
        }
      })
      .catch(() => {
        // Backend offline or unreachable -> show Login page (where user can also click Continue offline)
        if (active) setStatus('unauthenticated');
      });

    return () => {
      active = false;
    };
  }, []);

  const finalizeSignIn = useCallback(async (url: string, signedInUser: SyncUser) => {
    const cleanUrl = url.trim().replace(/\/+$/, '');
    const prevPref = loadAuthPref();

    // Protect privacy when switching to a different account on the same device
    if (prevPref.lastUserId && prevPref.lastUserId !== signedInUser.id) {
      await deleteAllData();
      saveSyncConfig({ serverUrl: cleanUrl, lastSyncedAt: null, lastSharedSyncedAt: null });
    } else {
      const cfg = loadSyncConfig();
      saveSyncConfig({
        serverUrl: cleanUrl,
        lastSyncedAt: cfg.lastSyncedAt,
        lastSharedSyncedAt: cfg.lastSharedSyncedAt,
      });
    }

    saveAuthPref({ localOnly: false, lastUserId: signedInUser.id });
    setServerUrl(cleanUrl);
    setUser(signedInUser);

    // Pull latest personal + shared flatmate ledger right after login (best effort)
    try {
      const cfg = loadSyncConfig();
      await runIncrementalSync(cleanUrl, cfg.lastSyncedAt, signedInUser.csrfToken, signedInUser);
    } catch {
      // Allow entering app even if initial sync encounters a transient issue
    }

    setStatus('authenticated');
  }, []);

  const signIn = useCallback(
    async (url: string, email: string, password: string) => {
      const u = await authLogin(url, email, password);
      await finalizeSignIn(url, u);
    },
    [finalizeSignIn],
  );

  const signUp = useCallback(
    async (url: string, email: string, password: string, username?: string) => {
      const u = await authRegister(url, email, password, username);
      await finalizeSignIn(url, u);
    },
    [finalizeSignIn],
  );

  const signOut = useCallback(async () => {
    try {
      await unsubscribeFromWebPush(serverUrl, user?.csrfToken);
      await authLogout(serverUrl, user?.csrfToken);
    } catch {
      // Clear local session state regardless of network status
    }
    const prevPref = loadAuthPref();
    saveAuthPref({ localOnly: false, lastUserId: prevPref.lastUserId });
    setUser(null);
    setStatus('unauthenticated');
  }, [serverUrl, user?.csrfToken]);

  const signOutAll = useCallback(async () => {
    try {
      await unsubscribeFromWebPush(serverUrl, user?.csrfToken);
      await authLogoutAll(serverUrl, user?.csrfToken);
    } catch {
      // Clear local session state regardless of network status
    }
    const prevPref = loadAuthPref();
    saveAuthPref({ localOnly: false, lastUserId: prevPref.lastUserId });
    setUser(null);
    setStatus('unauthenticated');
  }, [serverUrl, user?.csrfToken]);

  const continueOffline = useCallback(() => {
    const prevPref = loadAuthPref();
    saveAuthPref({ localOnly: true, lastUserId: prevPref.lastUserId });
    setUser(null);
    setStatus('local');
  }, []);

  const openLoginPage = useCallback(() => {
    const prevPref = loadAuthPref();
    saveAuthPref({ localOnly: false, lastUserId: prevPref.lastUserId });
    setStatus('unauthenticated');
  }, []);

  return (
    <AuthContext.Provider
      value={{ status, user, serverUrl, signIn, signUp, signOut, signOutAll, continueOffline, openLoginPage }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
