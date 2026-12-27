import { Bell, BellRing, Send } from 'lucide-react';
import { useToast } from '../../components/Toast';
import { Button, Card } from '../../components/ui';
import {
  requestBrowserNotificationPermission,
  saveReminderPrefs,
  showBrowserNotification,
  useReminders,
} from './remindersStore';

/**
 * Settings card for controlling split reminders & native browser notifications.
 */
export function ReminderSettingsCard() {
  const { showToast } = useToast();
  const { prefs, permission } = useReminders();

  const handleEnable = async () => {
    const res = await requestBrowserNotificationPermission();
    if (res === 'granted') {
      saveReminderPrefs({ ...prefs, browserNotificationsEnabled: true });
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

  const handleTest = async () => {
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
    permission === 'granted' && prefs.browserNotificationsEnabled
      ? 'Active'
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
            Split Reminders &amp; Notifications
          </h2>
          <p className="text-xs text-ink-muted mt-0.5">
            Get instant alerts whenever a connected member adds a split against you, or send 1-tap reminders to anyone you split with.
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
            statusLabel === 'Active'
              ? 'bg-accent-soft text-accent-ink'
              : 'bg-surface-subtle text-ink-muted'
          }`}
        >
          {statusLabel}
        </span>
      </div>

      <div className="space-y-3">
        <label className="flex items-start gap-2.5 text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={prefs.browserNotificationsEnabled}
            onChange={(e) =>
              saveReminderPrefs({ ...prefs, browserNotificationsEnabled: e.target.checked })
            }
            className="mt-1 h-4 w-4 accent-teal-600"
          />
          <span>
            <span className="font-medium block">Browser alerts for incoming splits</span>
            <span className="text-xs text-ink-muted">
              Shows an OS/phone notification when a connected member adds or updates a split with you.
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
      </div>

      <div className="flex flex-wrap gap-2 pt-1">
        {permission !== 'granted' && permission !== 'unsupported' && (
          <Button onClick={() => void handleEnable()}>
            <BellRing className="h-4 w-4" />
            Enable browser notifications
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
