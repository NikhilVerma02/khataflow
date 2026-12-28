import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { deleteAllData } from '../../data';
import { unsubscribeFromWebPush } from '../reminders/pushClient';
import {
  authLogin,
  authLogout,
  authLogoutAll,
  authRegister,
  fetchCurrentUser,
  getCachedUser,
  getSessionToken,
  loadSyncConfig,
  runIncrementalSync,
  saveCachedUser,
  saveSessionToken,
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
export type SessionCheckState = 'idle' | 'verifying' | 'unreachable';

interface AuthContextValue {
  status: AuthStatus;
  user: SyncUser | null;
  serverUrl: string;
  bootError: string | null;
  sessionCheckState: SessionCheckState;
  retrySessionCheck: () => void;
  verifySessionNow: () => void;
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
  const [bootError, setBootError] = useState<string | null>(null);
  const [sessionCheckState, setSessionCheckState] = useState<SessionCheckState>('idle');
  const [checkSeq, setCheckSeq] = useState(0);

  const retrySessionCheck = useCallback(() => {
    setBootError(null);
    setStatus('loading');
    setCheckSeq((n) => n + 1);
  }, []);

  const verifySessionNow = useCallback(() => {
    setSessionCheckState('verifying');
    fetchCurrentUser(serverUrl)
      .then((current) => {
        if (current) {
          setUser(current);
          setSessionCheckState('idle');
          setStatus('authenticated');
        } else {
          setUser(null);
          setSessionCheckState('idle');
          setStatus('unauthenticated');
        }
      })
      .catch(() => {
        setSessionCheckState('unreachable');
      });
  }, [serverUrl]);

  useEffect(() => {
    let active = true;
    const pref = loadAuthPref();
    const cfg = loadSyncConfig();
    setServerUrl(cfg.serverUrl);
    setBootError(null);

    if (pref.localOnly) {
      setSessionCheckState('idle');
      setStatus('local');
      return;
    }

    const cachedUser = getCachedUser();
    const savedToken = getSessionToken();
    const hasSavedSession = Boolean(cachedUser && savedToken);

    // Open the dashboard immediately using the saved session (no waiting for Render wake-up)
    if (hasSavedSession && cachedUser) {
      setUser(cachedUser);
      setStatus('authenticated');
      setSessionCheckState('verifying');
    }

    const verifySession = () => {
      if (hasSavedSession) setSessionCheckState('verifying');
      fetchCurrentUser(cfg.serverUrl)
        .then((current) => {
          if (!active) return;
          if (current) {
            setUser(current);
            setBootError(null);
            setSessionCheckState('idle');
            setStatus('authenticated');
          } else {
            // Explicit HTTP 401 — session genuinely expired or revoked
            setUser(null);
            setBootError(null);
            setSessionCheckState('idle');
            setStatus('unauthenticated');
          }
        })
        .catch(() => {
          if (!active) return;
          // Timeout, offline, or Render cold-start 502/503 must NEVER log out a signed-in user
          if (hasSavedSession) {
            setSessionCheckState('unreachable');
            return;
          }
          if (savedToken) {
            setBootError('The server is still waking up. Tap Retry to finish loading your session.');
            return;
          }
          setSessionCheckState('idle');
          setStatus('unauthenticated');
        });
    };

    verifySession();

    const onOnline = () => {
      if (hasSavedSession) verifySession();
    };
    window.addEventListener('online', onOnline);

    return () => {
      active = false;
      window.removeEventListener('online', onOnline);
    };
  }, [checkSeq]);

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
    saveCachedUser(signedInUser);
    setBootError(null);
    setSessionCheckState('idle');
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
    } finally {
      saveSessionToken(null);
    }
    const prevPref = loadAuthPref();
    saveAuthPref({ localOnly: false, lastUserId: prevPref.lastUserId });
    setUser(null);
    setBootError(null);
    setSessionCheckState('idle');
    setStatus('unauthenticated');
  }, [serverUrl, user?.csrfToken]);

  const signOutAll = useCallback(async () => {
    try {
      await unsubscribeFromWebPush(serverUrl, user?.csrfToken);
      await authLogoutAll(serverUrl, user?.csrfToken);
    } catch {
      // Clear local session state regardless of network status
    } finally {
      saveSessionToken(null);
    }
    const prevPref = loadAuthPref();
    saveAuthPref({ localOnly: false, lastUserId: prevPref.lastUserId });
    setUser(null);
    setBootError(null);
    setSessionCheckState('idle');
    setStatus('unauthenticated');
  }, [serverUrl, user?.csrfToken]);

  const continueOffline = useCallback(() => {
    const prevPref = loadAuthPref();
    saveAuthPref({ localOnly: true, lastUserId: prevPref.lastUserId });
    setUser(null);
    setBootError(null);
    setSessionCheckState('idle');
    setStatus('local');
  }, []);

  const openLoginPage = useCallback(() => {
    const prevPref = loadAuthPref();
    saveAuthPref({ localOnly: false, lastUserId: prevPref.lastUserId });
    setBootError(null);
    setSessionCheckState('idle');
    setStatus('unauthenticated');
  }, []);

  return (
    <AuthContext.Provider
      value={{
        status,
        user,
        serverUrl,
        bootError,
        sessionCheckState,
        retrySessionCheck,
        verifySessionNow,
        signIn,
        signUp,
        signOut,
        signOutAll,
        continueOffline,
        openLoginPage,
      }}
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
