import { useEffect } from 'react';
import { onLocalDataChanged } from '../../data';
import { useAuth } from '../auth/AuthContext';
import { loadSyncConfig, runIncrementalSync } from './syncClient';

/**
 * Silent background 2-way sync runner mounted inside AppShell when signed in.
 * Triggers:
 * - Immediately when mounted / signed in
 * - ~800ms after any local transaction change (so splits reach partners immediately!)
 * - Whenever the user focuses/returns to the browser tab
 * - Every 12 seconds while online and visible
 */
export function AutoSyncRunner() {
  const { status, user, serverUrl } = useAuth();

  useEffect(() => {
    if (status !== 'authenticated' || !user) return;

    let timer: number | null = null;
    let active = true;

    const triggerSync = () => {
      if (!active) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const cfg = loadSyncConfig();
      void runIncrementalSync(serverUrl, cfg.lastSyncedAt, user.csrfToken, user).catch(() => {
        // Silent background retry on next trigger
      });
    };

    const scheduleSoon = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(triggerSync, 800);
    };

    // Sync immediately on enter
    triggerSync();

    const unsub = onLocalDataChanged(scheduleSoon);
    const onFocus = () => triggerSync();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') triggerSync();
    };
    const interval = window.setInterval(triggerSync, 12_000);

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      active = false;
      unsub();
      if (timer !== null) window.clearTimeout(timer);
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [status, user, serverUrl]);

  return null;
}
