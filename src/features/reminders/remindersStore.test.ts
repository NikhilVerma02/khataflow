import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addReminder,
  buildBalanceReminderText,
  buildSplitReminderText,
  clearAllReminders,
  loadReminders,
  markAllRemindersRead,
  markReminderRead,
} from './remindersStore';

describe('remindersStore', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
        clear: () => store.clear(),
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('adds, deduplicates, marks read, and clears reminders', () => {
    const first = addReminder({
      dedupeKey: 'incoming:tx-1:2026-12-27T10:00:00Z',
      kind: 'incoming_split',
      title: 'Nikhil added a split with you',
      message: 'Zepto · ₹1,000 total · You owe ₹500',
      personName: 'Nikhil',
      merchant: 'Zepto',
      date: '2026-12-27',
      amountPaise: 100000,
      balanceDeltaPaise: -50000,
      txId: 'tx-1',
      fireBrowserNotification: false,
    });
    expect(first).not.toBeNull();
    expect(loadReminders()).toHaveLength(1);
    expect(loadReminders()[0]?.read).toBe(false);

    // Duplicate key must be skipped so sync polling never spams alerts
    const dup = addReminder({
      dedupeKey: 'incoming:tx-1:2026-12-27T10:00:00Z',
      kind: 'incoming_split',
      title: 'Nikhil added a split with you',
      message: 'duplicate',
      personName: 'Nikhil',
      merchant: 'Zepto',
      date: '2026-12-27',
      amountPaise: 100000,
      balanceDeltaPaise: -50000,
      fireBrowserNotification: false,
    });
    expect(dup).toBeNull();
    expect(loadReminders()).toHaveLength(1);

    markReminderRead(first!.id);
    expect(loadReminders()[0]?.read).toBe(true);

    addReminder({
      dedupeKey: 'outgoing:tx-2',
      kind: 'outgoing_split',
      title: 'Split added with Ashu',
      message: 'Swiggy · ₹400 total · Ashu owes ₹200',
      personName: 'Ashu',
      merchant: 'Swiggy',
      date: '2026-12-27',
      amountPaise: 40000,
      balanceDeltaPaise: 20000,
      fireBrowserNotification: false,
    });
    expect(loadReminders()).toHaveLength(2);
    markAllRemindersRead();
    expect(loadReminders().every((r) => r.read)).toBe(true);

    clearAllReminders();
    expect(loadReminders()).toHaveLength(0);
  });

  it('builds readable Indian-formatted share reminder messages', () => {
    const owed = buildSplitReminderText({
      personName: 'Ashu',
      merchant: 'Zepto',
      date: '2026-12-27',
      amountPaise: 100000,
      balanceDeltaPaise: 50000,
    });
    expect(owed).toContain('Ashu');
    expect(owed).toContain('Zepto');
    expect(owed).toContain('₹1,000');
    expect(owed).toContain('₹500');

    const bal = buildBalanceReminderText('Rohan', 125000);
    expect(bal).toContain('Rohan');
    expect(bal).toContain('₹1,250');
  });
});
