import { useEffect } from 'react';
import { useToast } from '../../components/Toast';
import { onLocalDataChanged } from '../../data';
import { useAuth } from '../auth/AuthContext';
import { subscribeToWebPush } from '../reminders/pushClient';
import {
  getNotificationPermission,
  loadReminderPrefs,
  onNewReminder,
} from '../reminders/remindersStore';
import { loadSyncConfig, runIncrementalSync } from './syncClient';

/**
 * Silent background 2-way sync runner mounted inside AppShell when signed in.
 * Triggers:
 * - Immediately when mounted / signed in
 * - ~500ms after any local transaction change (so splits reach partners immediately!)
 * - Whenever the user focuses/returns to the browser tab
 * - Every 8 seconds while online and visible
 *
 * Also shows an unmistakable in-app Toast alert whenever a connected friend adds/updates
 * a split against you (in addition to the Bell unread badge & browser OS notification).
 */
export function AutoSyncRunner() {
  const { status, user, serverUrl } = useAuth();
  const { showToast } = useToast();

  useEffect(() => {
    return onNewReminder((rem) => {
      if (rem.kind === 'incoming_split' || (rem.kind === 'settlement' && rem.dedupeKey.startsWith('incoming:'))) {
        showToast({
          message: `🔔 ${rem.title} — ${rem.message}`,
          tone: 'success',
          durationMs: 7000,
        });
      }
    });
  }, [showToast]);

  useEffect(() => {
    if (status !== 'authenticated' || !user) return;
    if (getNotificationPermission() !== 'granted') return;
    if (!loadReminderPrefs().browserNotificationsEnabled) return;
    void subscribeToWebPush(serverUrl, user.csrfToken).catch(() => {
      // Best-effort silent re-subscription when reopening or signing in
    });
  }, [status, user, serverUrl]);

  useEffect(() => {
    if (status !== 'authenticated' || !user) return;

    let timer: number | null = null;
    let active = true;

    const triggerSync = (silent: boolean) => {
      if (!active) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const cfg = loadSyncConfig();
      void runIncrementalSync(serverUrl, cfg.lastSyncedAt, user.csrfToken, user, { silent }).catch(
        () => {
          // Silent background retry on next trigger
        },
      );
    };

    const scheduleSoon = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => triggerSync(false), 500);
    };

    // Visible initial sync on enter; quiet background polling every 30s afterward
    triggerSync(false);

    const unsub = onLocalDataChanged(scheduleSoon);
    const onFocus = () => triggerSync(true);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') triggerSync(true);
    };
    const interval = window.setInterval(() => triggerSync(true), 30_000);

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
