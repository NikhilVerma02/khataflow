import { Bell, CheckCheck, Send, Trash2, Users, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useToast } from '../../components/Toast';
import { Button } from '../../components/ui';
import { listPeople, listTransactions, useLiveQuery } from '../../data';
import { computeBalancesByPerson, formatDisplayDate, formatPaise } from '../../domain';
import { useAuth } from '../auth/AuthContext';
import { shareOrCopyText } from '../summary/shareSummary';
import { subscribeToWebPush } from './pushClient';
import {
  buildBalanceReminderText,
  clearAllReminders,
  markAllRemindersRead,
  markReminderRead,
  requestBrowserNotificationPermission,
  useReminders,
} from './remindersStore';

/**
 * Header/sidebar notification bell + slide-over Reminders panel.
 * Displays:
 * - Incoming split alerts from connected partners
 * - Outgoing split reminders with 1-tap Share / Copy nudge
 * - Unsettled balance quick-remind buttons for every person who owes you
 */
export function RemindersBell({ compact = false }: { compact?: boolean }) {
  const { showToast } = useToast();
  const { user, serverUrl } = useAuth();
  const { reminders, unreadCount, permission } = useReminders();
  const [open, setOpen] = useState(false);

  const live = useLiveQuery(async () => {
    const [people, transactions] = await Promise.all([
      listPeople({ includeArchived: true }),
      listTransactions(),
    ]);
    return { people, transactions };
  }, []);

  const pendingBalances = useMemo(() => {
    const people = live.data?.people ?? [];
    const txs = live.data?.transactions ?? [];
    return computeBalancesByPerson(txs, people).filter((b) => b.balancePaise > 0);
  }, [live.data?.people, live.data?.transactions]);

  const handleEnableNotifications = async () => {
    const res = await requestBrowserNotificationPermission();
    if (res === 'granted') {
      if (user) {
        const sub = await subscribeToWebPush(serverUrl, user.csrfToken);
        if (sub.ok) {
          showToast({ message: 'Lock-screen split push enabled!', tone: 'success' });
          return;
        }
      }
      showToast({ message: 'Browser split reminders enabled!', tone: 'success' });
    } else if (res === 'denied') {
      showToast({ message: 'Blocked in browser settings. In-app reminders still work.' });
    } else {
      showToast({ message: 'Browser notifications unavailable on this device.' });
    }
  };

  const handleShare = async (text: string, label: string) => {
    const result = await shareOrCopyText(label, text);
    showToast({
      message: result === 'shared' ? 'Reminder sent!' : 'Reminder message copied — paste in WhatsApp/SMS',
      tone: 'success',
    });
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={unreadCount > 0 ? `Reminders (${unreadCount} unread)` : 'Reminders'}
        title="Split reminders"
        className={`relative inline-flex items-center justify-center rounded-xl transition-all cursor-pointer ${
          compact
            ? 'h-10 w-10 text-ink-muted hover:bg-surface-subtle hover:text-ink'
            : 'h-9 w-9 border border-transparent text-ink-muted hover:border-line hover:bg-surface-subtle hover:text-ink'
        }`}
      >
        <Bell className="h-[18px] w-[18px]" />
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 flex min-w-[18px] h-[18px] items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold text-white shadow-sm animate-pulse-soft">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs animate-enter"
          onClick={() => setOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Split reminders"
        >
          <div
            className="w-full max-w-md h-full bg-surface-elevated border-l border-line shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-line">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent-soft text-accent-ink">
                  <Bell className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-base font-bold leading-none">Split reminders</h2>
                  <p className="text-xs text-ink-soft mt-1">
                    {unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close reminders"
                onClick={() => setOpen(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-ink-muted hover:bg-surface-subtle hover:text-ink cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Browser permission prompt */}
            {permission === 'default' && (
              <div className="mx-4 mt-4 rounded-2xl border border-accent/35 bg-accent-soft/45 p-3.5 flex items-center justify-between gap-3">
                <p className="text-xs text-ink leading-snug">
                  Turn on browser alerts to get notified instantly when someone splits an expense with you.
                </p>
                <Button
                  className="min-h-[36px] text-xs px-3 shrink-0"
                  onClick={() => void handleEnableNotifications()}
                >
                  Enable
                </Button>
              </div>
            )}

            {/* Scrollable content */}
            <div className="flex-1 overflow-y-auto p-4 space-y-5">
              {/* Pending balances to remind */}
              {pendingBalances.length > 0 && (
                <section className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-soft px-1">
                    Quick remind (owes you)
                  </p>
                  <div className="space-y-2">
                    {pendingBalances.map((b) => (
                      <div
                        key={b.personId}
                        className="rounded-2xl border border-line bg-surface-subtle/60 px-3.5 py-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-ink text-xs font-bold">
                            {(b.name[0] ?? '?').toUpperCase()}
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold truncate">{b.name}</p>
                            <p className="text-[11px] text-accent-ink font-semibold tabular">
                              Owes {formatPaise(b.balancePaise)}
                            </p>
                          </div>
                        </div>
                        <Button
                          variant="secondary"
                          className="min-h-[34px] text-xs px-2.5 shrink-0"
                          onClick={() =>
                            void handleShare(
                              buildBalanceReminderText(b.name, b.balancePaise),
                              `Reminder for ${b.name}`,
                            )
                          }
                        >
                          <Send className="h-3.5 w-3.5" />
                          Remind
                        </Button>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Activity feed */}
              <section className="space-y-2">
                <div className="flex items-center justify-between px-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-soft">
                    Split activity alerts
                  </p>
                  {reminders.length > 0 && (
                    <div className="flex items-center gap-2">
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={() => markAllRemindersRead()}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent-ink hover:underline cursor-pointer"
                        >
                          <CheckCheck className="h-3.5 w-3.5" />
                          Mark read
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => clearAllReminders()}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-ink-soft hover:text-danger cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                        Clear
                      </button>
                    </div>
                  )}
                </div>

                {reminders.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-line bg-surface-subtle/40 p-8 text-center space-y-2">
                    <Users className="h-7 w-7 mx-auto text-ink-soft opacity-60" />
                    <p className="text-sm font-semibold text-ink-muted">No split alerts yet</p>
                    <p className="text-xs text-ink-soft">
                      Whenever you or a connected member adds a split, a reminder appears here automatically.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {reminders.map((rem) => (
                      <div
                        key={rem.id}
                        className={`rounded-2xl border p-3.5 space-y-2.5 transition-colors ${
                          rem.read
                            ? 'border-line bg-surface-subtle/35'
                            : 'border-accent/40 bg-accent-soft/30'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              {!rem.read && (
                                <span className="h-2 w-2 rounded-full bg-accent shrink-0" />
                              )}
                              <p className="text-sm font-semibold truncate">{rem.title}</p>
                            </div>
                            <p className="text-xs text-ink-muted mt-0.5 leading-snug">
                              {rem.message}
                            </p>
                            <p className="text-[11px] text-ink-soft mt-1 tabular">
                              {formatDisplayDate(rem.date)}
                            </p>
                          </div>
                          {rem.kind === 'incoming_split' ? (
                            <span className="shrink-0 rounded-full bg-warn-soft text-warn px-2 py-0.5 text-[10px] font-bold">
                              Incoming
                            </span>
                          ) : (
                            <span className="shrink-0 rounded-full bg-accent-soft text-accent-ink px-2 py-0.5 text-[10px] font-bold">
                              Split
                            </span>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1">
                          <div className="flex items-center gap-1.5">
                            <Button
                              variant="secondary"
                              className="min-h-[32px] text-[11px] px-2.5"
                              onClick={() => {
                                markReminderRead(rem.id);
                                void handleShare(rem.shareText, rem.title);
                              }}
                            >
                              <Send className="h-3 w-3" />
                              Send reminder
                            </Button>
                            {rem.txId && (
                              <Link
                                to={`/edit/${rem.txId}`}
                                onClick={() => {
                                  markReminderRead(rem.id);
                                  setOpen(false);
                                }}
                                className="text-[11px] font-semibold text-accent-ink hover:underline px-2"
                              >
                                View
                              </Link>
                            )}
                          </div>
                          {!rem.read && (
                            <button
                              type="button"
                              onClick={() => markReminderRead(rem.id)}
                              className="text-[11px] font-medium text-ink-soft hover:text-ink cursor-pointer"
                            >
                              Mark read
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
