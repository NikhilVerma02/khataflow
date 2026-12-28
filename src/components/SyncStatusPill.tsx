import { CheckCircle2, CloudOff, Loader2, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../features/auth/AuthContext';
import {
  getLiveSyncStatus,
  loadSyncConfig,
  onSyncStatusChange,
  runIncrementalSync,
} from '../features/sync/syncClient';

type PillMode = 'hidden' | 'verifying' | 'syncing' | 'done' | 'offline' | 'unreachable';

const SHOW_DELAY_MS = 1500;
const DONE_HOLD_MS = 2200;

/**
 * Single non-blocking reconnect & sync status pill.
 * - Never blocks taps or forces popups on every click.
 * - Delays showing by ~1.5s so quick syncs stay completely invisible.
 * - Gives mobile & desktop users clear feedback while Render wakes up.
 */
export function SyncStatusPill() {
  const { user, serverUrl, sessionCheckState, verifySessionNow } = useAuth();
  const [online, setOnline] = useState(
    () => (typeof navigator === 'undefined' ? true : navigator.onLine),
  );
  const [syncStatus, setSyncStatus] = useState(() => getLiveSyncStatus());
  const [pillMode, setPillMode] = useState<PillMode>('hidden');
  const shownBusyRef = useRef(false);

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    const unsub = onSyncStatusChange(setSyncStatus);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      unsub();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    if (!user) {
      shownBusyRef.current = false;
      setPillMode('hidden');
      return;
    }

    if (!online) {
      shownBusyRef.current = true;
      setPillMode('offline');
      return;
    }

    const isBusy =
      sessionCheckState === 'verifying' || (syncStatus.state === 'syncing' && syncStatus.visible);
    const isError = sessionCheckState === 'unreachable' || syncStatus.state === 'error';

    if (isError && !isBusy) {
      shownBusyRef.current = true;
      setPillMode('unreachable');
      return;
    }

    if (isBusy) {
      const target: PillMode =
        sessionCheckState === 'verifying' ? 'verifying' : 'syncing';
      if (shownBusyRef.current) {
        setPillMode(target);
        return;
      }
      const timer = window.setTimeout(() => {
        shownBusyRef.current = true;
        setPillMode(target);
      }, SHOW_DELAY_MS);
      return () => window.clearTimeout(timer);
    }

    // Idle & healthy: briefly show "All caught up" only if the pill was already visible
    if (shownBusyRef.current) {
      shownBusyRef.current = false;
      setPillMode('done');
      const timer = window.setTimeout(() => setPillMode('hidden'), DONE_HOLD_MS);
      return () => window.clearTimeout(timer);
    }

    setPillMode('hidden');
  }, [user, online, sessionCheckState, syncStatus.state]);

  if (!user || pillMode === 'hidden') return null;

  const handleRetry = () => {
    verifySessionNow();
    const cfg = loadSyncConfig();
    void runIncrementalSync(serverUrl, cfg.lastSyncedAt, user.csrfToken, user).catch(() => {
      // Pill transitions cleanly back to unreachable on failure
    });
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed top-[68px] lg:top-4 left-1/2 -translate-x-1/2 lg:left-[calc(50%+132px)] z-40 px-3 w-full max-w-md flex justify-center"
    >
      <div
        className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-semibold shadow-lg backdrop-blur-md transition-all duration-300 motion-reduce:transition-none ${
          pillMode === 'done'
            ? 'bg-emerald-950/90 border-emerald-500/40 text-emerald-100'
            : pillMode === 'offline' || pillMode === 'unreachable'
              ? 'bg-surface/95 border-warn/40 text-ink'
              : 'bg-surface/95 border-line text-ink'
        }`}
      >
        {pillMode === 'verifying' && (
          <>
            <span className="h-2 w-2 rounded-full bg-amber-400 animate-pulse motion-reduce:animate-none" />
            <span>Connecting to server · checking session…</span>
          </>
        )}
        {pillMode === 'syncing' && (
          <>
            <Loader2 className="h-3.5 w-3.5 text-accent animate-spin motion-reduce:animate-none" />
            <span>Syncing latest data…</span>
          </>
        )}
        {pillMode === 'done' && (
          <>
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
            <span>All caught up</span>
          </>
        )}
        {pillMode === 'offline' && (
          <>
            <CloudOff className="h-3.5 w-3.5 text-warn" />
            <span>Offline — changes saved on device</span>
          </>
        )}
        {pillMode === 'unreachable' && (
          <>
            <span className="h-2 w-2 rounded-full bg-warn" />
            <span>Server waking up — saved locally</span>
            <button
              type="button"
              onClick={handleRetry}
              className="pointer-events-auto ml-1 inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-bold text-accent-ink hover:bg-accent/20 cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" />
              Retry
            </button>
          </>
        )}
      </div>
    </div>
  );
}
