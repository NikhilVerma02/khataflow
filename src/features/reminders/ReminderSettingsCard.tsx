import { Bell, BellRing, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useToast } from '../../components/Toast';
import { Button, Card } from '../../components/ui';
import { formatUserError, updateSettings, type StoredSettings } from '../../data';
import { useAuth } from '../auth/AuthContext';
import {
  sendServerTestPush,
  subscribeToWebPush,
  unsubscribeFromWebPush,
} from './pushClient';
import {
  requestBrowserNotificationPermission,
  saveReminderPrefs,
  showBrowserNotification,
  useReminders,
} from './remindersStore';

/**
 * Settings card for controlling split reminders, browser alerts, and
 * closed-app W3C Web Push (VAPID) lock-screen notifications.
 */
export function ReminderSettingsCard({ settings }: { settings?: StoredSettings }) {
  const { showToast } = useToast();
  const { user, serverUrl } = useAuth();
  const { prefs, permission } = useReminders();
  const [pushState, setPushState] = useState<'unknown' | 'active' | 'unconfigured' | 'off'>('unknown');
  const scheduled = settings?.scheduledReminders ?? {
    cardDueEnabled: true,
    recurringDueEnabled: true,
    fridaySettleEnabled: false,
  };

  const updateScheduled = async (patch: Partial<typeof scheduled>) => {
    try {
      await updateSettings({
        scheduledReminders: {
          ...scheduled,
          ...patch,
        },
      });
      showToast({ message: 'Scheduled reminder preference saved', tone: 'success' });
    } catch (err) {
      showToast({ message: formatUserError(err, 'Could not save reminder setting.'), tone: 'danger' });
    }
  };

  useEffect(() => {
    if (!user || permission !== 'granted' || !prefs.browserNotificationsEnabled) {
      setPushState('off');
      return;
    }
    let active = true;
    void subscribeToWebPush(serverUrl, user.csrfToken).then((res) => {
      if (!active) return;
      if (res.ok) setPushState('active');
      else if (res.reason === 'server_unconfigured') setPushState('unconfigured');
      else setPushState('off');
    });
    return () => {
      active = false;
    };
  }, [user, serverUrl, permission, prefs.browserNotificationsEnabled]);

  const handleEnable = async () => {
    const res = await requestBrowserNotificationPermission();
    if (res === 'granted') {
      saveReminderPrefs({ ...prefs, browserNotificationsEnabled: true });
      if (user) {
        const sub = await subscribeToWebPush(serverUrl, user.csrfToken);
        if (sub.ok) {
          setPushState('active');
          showToast({
            message: 'Lock-screen push notifications enabled! Alerts arrive even when closed.',
            tone: 'success',
          });
          return;
        }
        if (sub.reason === 'server_unconfigured') {
          setPushState('unconfigured');
        }
      }
      showToast({ message: 'Browser split notifications enabled!', tone: 'success' });
    } else if (res === 'denied') {
      showToast({
        message: 'Notifications are blocked in your browser site settings.',
      });
    } else {
      showToast({
        message: 'This browser does not support native notifications. In-app bell alerts still work.',
      });
    }
  };

  const handleToggleBrowser = (checked: boolean) => {
    saveReminderPrefs({ ...prefs, browserNotificationsEnabled: checked });
    if (!checked && user) {
      void unsubscribeFromWebPush(serverUrl, user.csrfToken);
      setPushState('off');
    }
  };

  const handleTest = async () => {
    if (user && pushState === 'active') {
      const res = await sendServerTestPush(serverUrl, user.csrfToken);
      if (res.sent > 0) {
        showToast({ message: 'Lock-screen test push dispatched!', tone: 'success' });
        return;
      }
    }
    const sent = await showBrowserNotification(
      'KhataFlow test reminder',
      'You will see an alert here whenever someone splits an expense with you.',
      'khataflow-test-notification',
    );
    showToast({
      message: sent
        ? 'Test notification sent!'
        : 'Enable browser notifications first to see system alerts.',
      tone: sent ? 'success' : 'default',
    });
  };

  const statusLabel =
    pushState === 'active'
      ? 'Push active'
      : permission === 'granted' && prefs.browserNotificationsEnabled
        ? 'In-tab active'
        : permission === 'denied'
          ? 'Blocked'
          : permission === 'unsupported'
            ? 'In-app only'
            : 'Off';

  return (
    <Card className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold inline-flex items-center gap-2">
            <Bell className="h-4 w-4 text-accent-ink" />
            Split Reminders &amp; Lock-Screen Push
          </h2>
          <p className="text-xs text-ink-muted mt-0.5">
            Encrypted Web Push (VAPID, \$0 free) delivers alerts even when KhataFlow is closed — plus 1-tap share nudges for anyone.
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
            pushState === 'active' || statusLabel === 'In-tab active'
              ? 'bg-accent-soft text-accent-ink'
              : 'bg-surface-subtle text-ink-muted'
          }`}
        >
          {statusLabel}
        </span>
      </div>

      {pushState === 'unconfigured' && (
        <p className="rounded-xl bg-warn-soft/60 border border-warn/30 px-3 py-2 text-xs text-ink">
          Closed-app push requires <code>VAPID_PUBLIC_KEY</code> and <code>VAPID_PRIVATE_KEY</code> on your Render server. In-app &amp; open-tab alerts still work normally.
        </p>
      )}

      <div className="space-y-3">
        <label className="flex items-start gap-2.5 text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={prefs.browserNotificationsEnabled}
            onChange={(e) => handleToggleBrowser(e.target.checked)}
            className="mt-1 h-4 w-4 accent-teal-600"
          />
          <span>
            <span className="font-medium block">Lock-screen push &amp; browser alerts</span>
            <span className="text-xs text-ink-muted">
              Shows an encrypted phone notification when a connected member adds or updates a split (or sends an invite).
            </span>
          </span>
        </label>

        <label className="flex items-start gap-2.5 text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={prefs.remindOnOutgoingSplits}
            onChange={(e) =>
              saveReminderPrefs({ ...prefs, remindOnOutgoingSplits: e.target.checked })
            }
            className="mt-1 h-4 w-4 accent-teal-600"
          />
          <span>
            <span className="font-medium block">Create reminder when I add a split</span>
            <span className="text-xs text-ink-muted">
              Saves a quick-share nudge in the bell drawer and shows a &ldquo;Send reminder&rdquo; button after saving.
            </span>
          </span>
        </label>

        <div className="pt-3 mt-1 border-t border-line space-y-2.5">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
            Daily scheduled push alerts (9:00 AM IST)
          </p>
          <label className="flex items-start gap-2.5 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={scheduled.cardDueEnabled}
              onChange={(e) => void updateScheduled({ cardDueEnabled: e.target.checked })}
              className="mt-1 h-4 w-4 accent-teal-600"
            />
            <span>
              <span className="font-medium block">Credit card bill due alerts</span>
              <span className="text-xs text-ink-muted">
                Push alert 3 days before and on each active card&apos;s due date.
              </span>
            </span>
          </label>
          <label className="flex items-start gap-2.5 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={scheduled.recurringDueEnabled}
              onChange={(e) => void updateScheduled({ recurringDueEnabled: e.target.checked })}
              className="mt-1 h-4 w-4 accent-teal-600"
            />
            <span>
              <span className="font-medium block">Recurring bill alerts</span>
              <span className="text-xs text-ink-muted">
                Push alert 1 day before and on the due day for rent, Wi-Fi &amp; subscriptions.
              </span>
            </span>
          </label>
          <label className="flex items-start gap-2.5 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={scheduled.fridaySettleEnabled}
              onChange={(e) => void updateScheduled({ fridaySettleEnabled: e.target.checked })}
              className="mt-1 h-4 w-4 accent-teal-600"
            />
            <span>
              <span className="font-medium block">Friday settle-up nudge</span>
              <span className="text-xs text-ink-muted">
                Weekly reminder to check and clear splits with connected friends before the weekend.
              </span>
            </span>
          </label>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 pt-1">
        {permission !== 'granted' && permission !== 'unsupported' && (
          <Button onClick={() => void handleEnable()}>
            <BellRing className="h-4 w-4" />
            Enable notifications
          </Button>
        )}
        <Button variant="secondary" onClick={() => void handleTest()}>
          <Send className="h-4 w-4" />
          Send test alert
        </Button>
      </div>
    </Card>
  );
}
