import { useEffect, useState } from 'react';
import { formatDisplayDate, formatPaise, type LocalDate, type Paise } from '../../domain';

const REMINDERS_KEY = 'khataflow.reminders.v1';
const PREFS_KEY = 'khataflow.reminders.prefs.v1';
const MAX_REMINDERS = 80;

export type ReminderKind = 'incoming_split' | 'outgoing_split' | 'settlement';

export interface SplitReminder {
  id: string;
  dedupeKey: string;
  kind: ReminderKind;
  title: string;
  message: string;
  personName: string;
  merchant: string;
  date: LocalDate;
  amountPaise: Paise;
  /** Positive: partner owes me. Negative: I owe partner. */
  balanceDeltaPaise: Paise;
  txId?: string;
  shareText: string;
  read: boolean;
  createdAt: string;
}

export interface ReminderPrefs {
  browserNotificationsEnabled: boolean;
  remindOnOutgoingSplits: boolean;
}

const DEFAULT_PREFS: ReminderPrefs = {
  browserNotificationsEnabled: true,
  remindOnOutgoingSplits: true,
};

type Listener = () => void;
type NewReminderListener = (reminder: SplitReminder) => void;
const listeners = new Set<Listener>();
const newReminderListeners = new Set<NewReminderListener>();

function emit(): void {
  for (const fn of listeners) {
    fn();
  }
}

export function onNewReminder(listener: NewReminderListener): () => void {
  newReminderListeners.add(listener);
  return () => {
    newReminderListeners.delete(listener);
  };
}

export function subscribeReminders(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function hasStorage(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

export function loadReminderPrefs(): ReminderPrefs {
  if (!hasStorage()) return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<ReminderPrefs>;
    return {
      browserNotificationsEnabled:
        typeof parsed.browserNotificationsEnabled === 'boolean'
          ? parsed.browserNotificationsEnabled
          : DEFAULT_PREFS.browserNotificationsEnabled,
      remindOnOutgoingSplits:
        typeof parsed.remindOnOutgoingSplits === 'boolean'
          ? parsed.remindOnOutgoingSplits
          : DEFAULT_PREFS.remindOnOutgoingSplits,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function saveReminderPrefs(prefs: ReminderPrefs): void {
  if (!hasStorage()) return;
  window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  emit();
}

export function loadReminders(): SplitReminder[] {
  if (!hasStorage()) return [];
  try {
    const raw = window.localStorage.getItem(REMINDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as SplitReminder[]) : [];
  } catch {
    return [];
  }
}

function saveReminders(items: SplitReminder[]): void {
  if (!hasStorage()) return;
  window.localStorage.setItem(REMINDERS_KEY, JSON.stringify(items.slice(0, MAX_REMINDERS)));
  emit();
}

export function buildSplitReminderText(input: {
  personName: string;
  merchant: string;
  date: LocalDate;
  amountPaise: Paise;
  balanceDeltaPaise: Paise;
}): string {
  const dateLabel = formatDisplayDate(input.date);
  const total = formatPaise(input.amountPaise);
  if (input.balanceDeltaPaise > 0) {
    return `Hi ${input.personName}, quick reminder for ${input.merchant || 'shared expense'} (${dateLabel}): ${total} total — your share is ${formatPaise(input.balanceDeltaPaise)}. Please settle up when free!`;
  }
  if (input.balanceDeltaPaise < 0) {
    return `Hi ${input.personName}, noted ${input.merchant || 'shared expense'} (${dateLabel}): ${total} total — my share is ${formatPaise(Math.abs(input.balanceDeltaPaise))}.`;
  }
  return `Hi ${input.personName}, reminder regarding ${input.merchant || 'shared expense'} (${dateLabel}) of ${total}.`;
}

export function buildBalanceReminderText(personName: string, balancePaise: Paise): string {
  if (balancePaise > 0) {
    return `Hi ${personName}, gentle reminder that you owe ${formatPaise(balancePaise)} on KhataFlow. Let's settle up whenever convenient!`;
  }
  return `Hi ${personName}, I currently owe you ${formatPaise(Math.abs(balancePaise))} on KhataFlow.`;
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

export async function requestBrowserNotificationPermission(): Promise<
  NotificationPermission | 'unsupported'
> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  const result = await Notification.requestPermission();
  emit();
  return result;
}

/**
 * Fires a native browser/PWA notification when permitted and enabled.
 * Falls back silently when unsupported or denied.
 */
export async function showBrowserNotification(
  title: string,
  body: string,
  tag?: string,
): Promise<boolean> {
  const prefs = loadReminderPrefs();
  if (!prefs.browserNotificationsEnabled) return false;
  if (getNotificationPermission() !== 'granted') return false;

  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, {
          body,
          tag,
          icon: './pwa-192x192.png',
          badge: './pwa-192x192.png',
        });
        return true;
      }
    }
    new Notification(title, { body, tag, icon: './pwa-192x192.png' });
    return true;
  } catch {
    return false;
  }
}

export interface AddReminderInput {
  dedupeKey: string;
  kind: ReminderKind;
  title: string;
  message: string;
  personName: string;
  merchant: string;
  date: LocalDate;
  amountPaise: Paise;
  balanceDeltaPaise: Paise;
  txId?: string;
  shareText?: string;
  fireBrowserNotification?: boolean;
}

/**
 * Adds a reminder if its dedupeKey hasn't been recorded yet.
 * Returns the newly created reminder, or null if skipped as duplicate.
 */
export function addReminder(input: AddReminderInput): SplitReminder | null {
  const current = loadReminders();
  if (current.some((r) => r.dedupeKey === input.dedupeKey)) {
    return null;
  }

  const reminder: SplitReminder = {
    id:
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `rem-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    dedupeKey: input.dedupeKey,
    kind: input.kind,
    title: input.title,
    message: input.message,
    personName: input.personName,
    merchant: input.merchant,
    date: input.date,
    amountPaise: input.amountPaise,
    balanceDeltaPaise: input.balanceDeltaPaise,
    txId: input.txId,
    shareText:
      input.shareText ??
      buildSplitReminderText({
        personName: input.personName,
        merchant: input.merchant,
        date: input.date,
        amountPaise: input.amountPaise,
        balanceDeltaPaise: input.balanceDeltaPaise,
      }),
    read: false,
    createdAt: new Date().toISOString(),
  };

  saveReminders([reminder, ...current]);

  for (const fn of newReminderListeners) {
    fn(reminder);
  }

  if (input.fireBrowserNotification !== false) {
    void showBrowserNotification(reminder.title, reminder.message, reminder.dedupeKey);
  }
  return reminder;
}

export function markReminderRead(id: string): void {
  const next = loadReminders().map((r) => (r.id === id ? { ...r, read: true } : r));
  saveReminders(next);
}

export function markAllRemindersRead(): void {
  const next = loadReminders().map((r) => (r.read ? r : { ...r, read: true }));
  saveReminders(next);
}

export function clearAllReminders(): void {
  saveReminders([]);
}

export function useReminders(): {
  reminders: SplitReminder[];
  unreadCount: number;
  prefs: ReminderPrefs;
  permission: NotificationPermission | 'unsupported';
} {
  const [reminders, setReminders] = useState<SplitReminder[]>(() => loadReminders());
  const [prefs, setPrefs] = useState<ReminderPrefs>(() => loadReminderPrefs());
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getNotificationPermission(),
  );

  useEffect(() => {
    const sync = () => {
      setReminders(loadReminders());
      setPrefs(loadReminderPrefs());
      setPermission(getNotificationPermission());
    };
    const unsub = subscribeReminders(sync);
    const onStorage = (e: StorageEvent) => {
      if (e.key === REMINDERS_KEY || e.key === PREFS_KEY) sync();
    };
    window.addEventListener('storage', onStorage);
    return () => {
      unsub();
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const unreadCount = reminders.filter((r) => !r.read).length;
  return { reminders, unreadCount, prefs, permission };
}
