import { db, ensureSeeded, markSeeded, SETTINGS_ID, triggerFileDownload } from '../../data';
import {
  computeTransactionImpact,
  DEFAULT_PERSON_ID,
  formatPaise,
  type CardStatementMeta,
  type Category,
  type PaymentApp,
  type PaymentSource,
  type Person,
  type RecurringExpense,
  type SavingsGoal,
  type Transaction,
} from '../../domain';
import { addReminder } from '../reminders/remindersStore';

const SYNC_STORAGE_KEY = 'khataflow.sync.config.v1';
const SESSION_TOKEN_KEY = 'khataflow.session.token.v1';
const CACHED_USER_KEY = 'khataflow.auth.user.v1';
const DEFAULT_SERVER_URL = (
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() || 'http://localhost:8000'
).replace(/\/+$/, '');

let memorySessionToken: string | null = null;

export function saveCachedUser(user: SyncUser | null): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  if (!user) {
    window.localStorage.removeItem(CACHED_USER_KEY);
    return;
  }
  const safeProfile: SyncUser = {
    id: user.id,
    email: user.email,
    username: user.username ?? null,
    csrfToken: user.csrfToken,
    isAdmin: Boolean(user.isAdmin),
  };
  window.localStorage.setItem(CACHED_USER_KEY, JSON.stringify(safeProfile));
}

export function getCachedUser(): SyncUser | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(CACHED_USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SyncUser>;
    if (
      typeof parsed.id !== 'string' ||
      !parsed.id ||
      typeof parsed.email !== 'string' ||
      !parsed.email ||
      typeof parsed.csrfToken !== 'string'
    ) {
      return null;
    }
    return {
      id: parsed.id,
      email: parsed.email,
      username: typeof parsed.username === 'string' ? parsed.username : null,
      csrfToken: parsed.csrfToken,
      isAdmin: Boolean(parsed.isAdmin),
    };
  } catch {
    return null;
  }
}

export function saveSessionToken(token: string | null | undefined): void {
  memorySessionToken = token && token.trim() ? token.trim() : null;
  if (typeof window !== 'undefined' && window.localStorage) {
    if (memorySessionToken) {
      window.localStorage.setItem(SESSION_TOKEN_KEY, memorySessionToken);
    } else {
      window.localStorage.removeItem(SESSION_TOKEN_KEY);
      window.localStorage.removeItem(CACHED_USER_KEY);
    }
  }
}

export function getSessionToken(): string | null {
  if (memorySessionToken) return memorySessionToken;
  if (typeof window !== 'undefined' && window.localStorage) {
    const raw = window.localStorage.getItem(SESSION_TOKEN_KEY);
    if (raw && raw.trim()) {
      memorySessionToken = raw.trim();
      return memorySessionToken;
    }
  }
  return null;
}

export function buildAuthHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const token = getSessionToken();
  return token ? { ...extra, Authorization: `Bearer ${token}` } : { ...extra };
}

export interface SyncConfig {
  serverUrl: string;
  lastSyncedAt: string | null;
  lastSharedSyncedAt: string | null;
}

export interface SyncUser {
  id: string;
  email: string;
  username?: string | null;
  csrfToken: string;
  isAdmin?: boolean;
  sessionToken?: string | null;
}

export interface HouseholdConnectionInfo {
  id: string;
  status: string;
  inviteCode: string;
  inviteEmail: string | null;
  partnerEmail: string | null;
  partnerUsername?: string | null;
  partnerUserId: string | null;
  partnerUpiId?: string | null;
  partnerUpiQrData?: string | null;
  isInitiator: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface HouseholdStatus {
  active: HouseholdConnectionInfo | null;
  connections: HouseholdConnectionInfo[];
  pendingIncoming: HouseholdConnectionInfo[];
  pendingOutgoing: HouseholdConnectionInfo[];
}

interface SyncBundle {
  paymentSources: PaymentSource[];
  paymentApps: PaymentApp[];
  categories: Category[];
  transactions: Transaction[];
  cardStatementMeta: CardStatementMeta[];
  recurringExpenses: RecurringExpense[];
  savingsGoals: SavingsGoal[];
  people?: Person[];
  settings: {
    monthlyBudgetPaise: number | null;
    flatmateName: string;
    theme: 'light' | 'dark' | 'system';
    lastBackupAt?: string | null;
    upiId?: string | null;
    upiQrDataUrl?: string | null;
    scheduledReminders?: {
      cardDueEnabled: boolean;
      recurringDueEnabled: boolean;
      fridaySettleEnabled: boolean;
    } | null;
    updatedAt: string;
  } | null;
}

export interface LiveSyncStatus {
  state: 'idle' | 'syncing' | 'error';
  lastError: string | null;
  lastSuccessAt: string | null;
  /** True only for initial connect, manual Retry, or user-initiated writes (suppresses pill spam on quiet polls). */
  visible: boolean;
}

let liveSyncStatus: LiveSyncStatus = {
  state: 'idle',
  lastError: null,
  lastSuccessAt: null,
  visible: false,
};
const syncStatusListeners = new Set<(s: LiveSyncStatus) => void>();

function setLiveSyncStatus(next: LiveSyncStatus): void {
  liveSyncStatus = next;
  for (const fn of syncStatusListeners) {
    fn(liveSyncStatus);
  }
}

export function getLiveSyncStatus(): LiveSyncStatus {
  return liveSyncStatus;
}

export function onSyncStatusChange(listener: (s: LiveSyncStatus) => void): () => void {
  syncStatusListeners.add(listener);
  return () => {
    syncStatusListeners.delete(listener);
  };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 25_000,
): Promise<Response> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    globalThis.clearTimeout(timer);
  }
}

export function displayNameFromEmail(email: string | null | undefined): string {
  if (!email) return 'Member';
  const local = email.split('@')[0] ?? 'Member';
  const cleaned = local.replace(/[._-]+/g, ' ').trim();
  if (!cleaned) return 'Member';
  return cleaned
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function loadSyncConfig(): SyncConfig {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { serverUrl: DEFAULT_SERVER_URL, lastSyncedAt: null, lastSharedSyncedAt: null };
  }
  try {
    const raw = window.localStorage.getItem(SYNC_STORAGE_KEY);
    if (!raw) {
      return { serverUrl: DEFAULT_SERVER_URL, lastSyncedAt: null, lastSharedSyncedAt: null };
    }
    const parsed = JSON.parse(raw) as Partial<SyncConfig>;
    return {
      serverUrl: typeof parsed.serverUrl === 'string' && parsed.serverUrl.trim() ? parsed.serverUrl : DEFAULT_SERVER_URL,
      lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null,
      lastSharedSyncedAt:
        typeof parsed.lastSharedSyncedAt === 'string' ? parsed.lastSharedSyncedAt : null,
    };
  } catch {
    return { serverUrl: DEFAULT_SERVER_URL, lastSyncedAt: null, lastSharedSyncedAt: null };
  }
}

export function saveSyncConfig(config: SyncConfig): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  window.localStorage.setItem(
    SYNC_STORAGE_KEY,
    JSON.stringify({
      ...config,
      serverUrl: config.serverUrl.trim().replace(/\/+$/, ''),
    }),
  );
}

function readCsrfCookie(): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(/(?:^|;\s*)kf_csrf=([^;]+)/);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

function baseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

async function parseError(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { detail?: { message?: string } };
    if (body?.detail?.message) return body.detail.message;
  } catch {
    // ignore
  }
  return `Request failed (HTTP ${res.status}).`;
}

export async function fetchCurrentUser(
  serverUrl: string,
  timeoutMs = 60_000,
): Promise<SyncUser | null> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl(serverUrl)}/api/auth/me`, {
      credentials: 'include',
      headers: buildAuthHeaders(),
      signal: controller.signal,
    });
    if (res.status === 401) {
      saveSessionToken(null);
      return null;
    }
    if (!res.ok) throw new Error(await parseError(res));
    const user = (await res.json()) as SyncUser;
    saveCachedUser(user);
    return user;
  } finally {
    globalThis.clearTimeout(timer);
  }
}

export async function authRegister(
  serverUrl: string,
  email: string,
  password: string,
  username?: string,
): Promise<SyncUser> {
  const res = await fetch(`${baseUrl(serverUrl)}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({
      email,
      password,
      username: username?.trim() || undefined,
    }),
  });
  if (!res.ok) throw new Error(await parseError(res));
  const data = (await res.json()) as SyncUser;
  if (data.sessionToken) saveSessionToken(data.sessionToken);
  saveCachedUser(data);
  return data;
}

export async function authLogin(
  serverUrl: string,
  email: string,
  password: string,
): Promise<SyncUser> {
  const res = await fetch(`${baseUrl(serverUrl)}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) throw new Error(await parseError(res));
  const data = (await res.json()) as SyncUser;
  if (data.sessionToken) saveSessionToken(data.sessionToken);
  saveCachedUser(data);
  return data;
}

export async function authLogout(serverUrl: string, csrfToken?: string): Promise<void> {
  const token = csrfToken || readCsrfCookie() || '';
  try {
    const res = await fetch(`${baseUrl(serverUrl)}/api/auth/logout`, {
      method: 'POST',
      headers: buildAuthHeaders({ 'X-CSRF-Token': token }),
      credentials: 'include',
    });
    if (!res.ok && res.status !== 401) throw new Error(await parseError(res));
  } finally {
    saveSessionToken(null);
  }
}

export async function authLogoutAll(serverUrl: string, csrfToken?: string): Promise<number> {
  const token = csrfToken || readCsrfCookie() || '';
  try {
    const res = await fetch(`${baseUrl(serverUrl)}/api/auth/logout-all`, {
      method: 'POST',
      headers: buildAuthHeaders({ 'X-CSRF-Token': token }),
      credentials: 'include',
    });
    if (!res.ok && res.status !== 401) throw new Error(await parseError(res));
    if (res.ok) {
      const data = (await res.json()) as { revokedSessions?: number };
      return data.revokedSessions ?? 0;
    }
    return 0;
  } finally {
    saveSessionToken(null);
  }
}

export interface ActiveSessionDevice {
  id: string;
  deviceLabel: string;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export async function listActiveSessions(serverUrl: string): Promise<ActiveSessionDevice[]> {
  const res = await fetchWithTimeout(
    `${baseUrl(serverUrl)}/api/auth/sessions`,
    {
      credentials: 'include',
      headers: buildAuthHeaders(),
    },
    15_000,
  );
  if (!res.ok) throw new Error(await parseError(res));
  const data = (await res.json()) as { sessions?: ActiveSessionDevice[] };
  return data.sessions ?? [];
}

export async function revokeActiveSession(
  serverUrl: string,
  sessionId: string,
  csrfToken?: string,
): Promise<void> {
  const token = csrfToken || readCsrfCookie() || '';
  const res = await fetchWithTimeout(
    `${baseUrl(serverUrl)}/api/auth/sessions/${encodeURIComponent(sessionId)}`,
    {
      method: 'DELETE',
      headers: buildAuthHeaders({ 'X-CSRF-Token': token }),
      credentials: 'include',
    },
    15_000,
  );
  if (!res.ok) throw new Error(await parseError(res));
}

export async function deleteServerAccount(serverUrl: string, csrfToken?: string): Promise<void> {
  const token = csrfToken || readCsrfCookie() || '';
  const res = await fetch(`${baseUrl(serverUrl)}/api/auth/account`, {
    method: 'DELETE',
    headers: buildAuthHeaders({ 'X-CSRF-Token': token }),
    credentials: 'include',
  });
  if (!res.ok) throw new Error(await parseError(res));
  saveSessionToken(null);
}

export async function downloadServerExport(serverUrl: string): Promise<void> {
  const res = await fetch(`${baseUrl(serverUrl)}/api/sync/export`, {
    credentials: 'include',
    headers: buildAuthHeaders(),
  });
  if (!res.ok) throw new Error(await parseError(res));
  const json = await res.text();
  triggerFileDownload(json, 'khataflow-cloud-export.json', 'application/json');
}

export async function fetchHouseholdStatus(serverUrl: string): Promise<HouseholdStatus> {
  const res = await fetchWithTimeout(
    `${baseUrl(serverUrl)}/api/household`,
    {
      credentials: 'include',
      headers: buildAuthHeaders(),
    },
    25_000,
  );
  if (!res.ok) throw new Error(await parseError(res));
  const data = (await res.json()) as Partial<HouseholdStatus>;
  return {
    active: data.active ?? null,
    connections: data.connections ?? (data.active ? [data.active] : []),
    pendingIncoming: data.pendingIncoming ?? [],
    pendingOutgoing: data.pendingOutgoing ?? [],
  };
}

export async function createHouseholdInvite(
  serverUrl: string,
  partnerEmail: string,
  csrfToken?: string,
): Promise<HouseholdConnectionInfo> {
  const token = csrfToken || readCsrfCookie() || '';
  const res = await fetch(`${baseUrl(serverUrl)}/api/household/invite`, {
    method: 'POST',
    headers: buildAuthHeaders({
      'Content-Type': 'application/json',
      'X-CSRF-Token': token,
    }),
    credentials: 'include',
    body: JSON.stringify({ partnerEmail: partnerEmail.trim() || null }),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as HouseholdConnectionInfo;
}

export async function acceptHouseholdInvite(
  serverUrl: string,
  payload: { inviteCode?: string; connectionId?: string },
  csrfToken?: string,
): Promise<HouseholdConnectionInfo> {
  const token = csrfToken || readCsrfCookie() || '';
  const res = await fetch(`${baseUrl(serverUrl)}/api/household/accept`, {
    method: 'POST',
    headers: buildAuthHeaders({
      'Content-Type': 'application/json',
      'X-CSRF-Token': token,
    }),
    credentials: 'include',
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as HouseholdConnectionInfo;
}

export async function disconnectHousehold(
  serverUrl: string,
  csrfToken?: string,
  connectionId?: string,
): Promise<void> {
  const token = csrfToken || readCsrfCookie() || '';
  const qs = connectionId ? `?connectionId=${encodeURIComponent(connectionId)}` : '';
  const res = await fetch(`${baseUrl(serverUrl)}/api/household${qs}`, {
    method: 'DELETE',
    headers: buildAuthHeaders({ 'X-CSRF-Token': token }),
    credentials: 'include',
  });
  if (!res.ok) throw new Error(await parseError(res));
}

function isShareableTransaction(tx: Transaction): boolean {
  if (tx.sharedFromPartner) return false; // creator-only: never echo partner entries back
  if (tx.type === 'transfer') return false;
  if (tx.type === 'settlement') return true;
  if ((tx.friendSharePaise ?? 0) > 0) return true;
  if (tx.splitMode !== 'only_mine') return true;
  return tx.paidBy === 'flatmate'; // "bought specifically for me"
}

/**
 * Ensures every connected server member exists as a local Person record on this device.
 * If a user already added "Ashu" manually (by matching email or name), links that existing row
 * instead of creating a duplicate!
 */
export async function syncConnectedPeopleLocally(
  connections: readonly HouseholdConnectionInfo[],
): Promise<Map<string, Person>> {
  const allLocal = await db.people.toArray();
  const activeLocal = allLocal.filter((p) => !p.deletedAt);
  const byPartnerUserId = new Map<string, Person>();
  const activeConnectionIds = new Set(connections.map((c) => c.id));
  const now = new Date().toISOString();

  await db.transaction('rw', [db.people], async () => {
    for (const conn of connections) {
      if (!conn.partnerUserId) continue;
      const partnerEmail = conn.partnerEmail?.toLowerCase() ?? '';
      const inferredName = conn.partnerUsername?.trim() || displayNameFromEmail(conn.partnerEmail);

      let matched =
        activeLocal.find((p) => p.linkedUserId === conn.partnerUserId) ??
        (partnerEmail ? activeLocal.find((p) => p.email?.toLowerCase() === partnerEmail) : undefined) ??
        activeLocal.find(
          (p) =>
            p.id !== DEFAULT_PERSON_ID &&
            !p.linkedUserId &&
            p.name.trim().toLowerCase() === inferredName.toLowerCase(),
        );

      if (matched) {
        const preferredName = conn.partnerUsername?.trim() || matched.name;
        const nextUpiId = conn.partnerUpiId?.trim() || undefined;
        const nextUpiQr = conn.partnerUpiQrData?.trim() || undefined;
        const needsUpdate =
          matched.linkedUserId !== conn.partnerUserId ||
          matched.connectionId !== conn.id ||
          (conn.partnerEmail && matched.email !== conn.partnerEmail) ||
          (conn.partnerUsername?.trim() && matched.name !== preferredName) ||
          matched.upiId !== nextUpiId ||
          matched.upiQrDataUrl !== nextUpiQr ||
          matched.archived;
        if (needsUpdate) {
          matched = {
            ...matched,
            name: preferredName,
            email: conn.partnerEmail ?? matched.email,
            upiId: nextUpiId,
            upiQrDataUrl: nextUpiQr,
            linkedUserId: conn.partnerUserId,
            connectionId: conn.id,
            archived: false,
            updatedAt: now,
          };
          await db.people.put(matched);
        }
      } else {
        matched = {
          id: `partner-${conn.partnerUserId}`,
          name: inferredName,
          email: conn.partnerEmail ?? undefined,
          upiId: conn.partnerUpiId?.trim() || undefined,
          upiQrDataUrl: conn.partnerUpiQrData?.trim() || undefined,
          linkedUserId: conn.partnerUserId,
          connectionId: conn.id,
          note: 'Connected member',
          archived: false,
          createdAt: now,
          updatedAt: now,
        };
        await db.people.put(matched);
        activeLocal.push(matched);
      }

      byPartnerUserId.set(conn.partnerUserId, matched);
    }

    // Clear stale connectionId if a member was disconnected on the server
    for (const p of activeLocal) {
      if (p.connectionId && !activeConnectionIds.has(p.connectionId)) {
        await db.people.put({
          ...p,
          connectionId: undefined,
          updatedAt: now,
        });
      }
    }
  });

  return byPartnerUserId;
}

let inFlightSync: Promise<{
  serverTime: string;
  pushed: number;
  pulled: number;
  sharedPushed: number;
  sharedPulled: number;
}> | null = null;
let pendingResync = false;

/**
 * Full incremental personal sync + multi-member 2-way shared ledger sync.
 * Deduplicates concurrent calls and queues one follow-up sync if a write happened mid-sync.
 */
export async function runIncrementalSync(
  serverUrl: string,
  _since: string | null,
  csrfToken?: string,
  currentUser?: SyncUser,
  options?: { silent?: boolean },
): Promise<{
  serverTime: string;
  pushed: number;
  pulled: number;
  sharedPushed: number;
  sharedPulled: number;
}> {
  const silent = Boolean(options?.silent);
  if (inFlightSync) {
    // Only queue a follow-up sync for real user writes / explicit syncs — never from quiet background polls
    if (!silent) pendingResync = true;
    return inFlightSync;
  }

  const task = (async () => {
    await ensureSeeded(db);
    setLiveSyncStatus({
      state: 'syncing',
      lastError: liveSyncStatus.lastError,
      lastSuccessAt: liveSyncStatus.lastSuccessAt,
      visible: !silent,
    });

    const [
      paymentSources,
      paymentApps,
      categories,
      transactions,
      cardStatementMeta,
      recurringExpenses,
      savingsGoals,
      people,
      settings,
    ] = await Promise.all([
      db.paymentSources.toArray(),
      db.paymentApps.toArray(),
      db.categories.toArray(),
      db.transactions.toArray(),
      db.cardStatementMeta.toArray(),
      db.recurringExpenses.toArray(),
      db.savingsGoals.toArray(),
      db.people.toArray(),
      db.settings.get(SETTINGS_ID),
    ]);

    // Never upload partner-owned shared entries into personal /api/sync (they sync cleanly via
    // /api/household/sync with exact partner identity). Send full personal state with since=null
    // so device clock differences between phone and laptop never drop or hide transactions.
    const ownTransactions = transactions.filter((tx) => !tx.sharedFromPartner);

    const outgoing: SyncBundle = {
      paymentSources,
      paymentApps,
      categories,
      transactions: ownTransactions,
      cardStatementMeta,
      recurringExpenses,
      savingsGoals,
      people,
      settings: settings
        ? {
            monthlyBudgetPaise: settings.monthlyBudgetPaise,
            flatmateName: settings.flatmateName,
            theme: settings.theme,
            lastBackupAt: settings.lastBackupAt ?? null,
            upiId: settings.upiId ?? null,
            upiQrDataUrl: settings.upiQrDataUrl ?? null,
            scheduledReminders: settings.scheduledReminders ?? null,
            updatedAt: settings.updatedAt,
          }
        : null,
    };

    const token = csrfToken || readCsrfCookie() || '';
    const res = await fetchWithTimeout(
      `${baseUrl(serverUrl)}/api/sync`,
      {
        method: 'POST',
        headers: buildAuthHeaders({
          'Content-Type': 'application/json',
          'X-CSRF-Token': token,
        }),
        credentials: 'include',
        body: JSON.stringify({ since: null, changes: outgoing }),
      },
      25_000,
    );
    if (!res.ok) throw new Error(await parseError(res));

    const body = (await res.json()) as {
      serverTime: string;
      appliedCount: number;
      changes: SyncBundle;
    };

    let pulled = 0;
    await db.transaction(
      'rw',
      [
        db.paymentSources,
        db.paymentApps,
        db.categories,
        db.transactions,
        db.cardStatementMeta,
        db.recurringExpenses,
        db.savingsGoals,
        db.people,
        db.settings,
      ],
      async () => {
        for (const item of body.changes.paymentSources) {
          const local = await db.paymentSources.get(item.id);
          if (!local || item.updatedAt > local.updatedAt) {
            await db.paymentSources.put(item);
            pulled += 1;
          }
        }
        for (const item of body.changes.paymentApps) {
          const local = await db.paymentApps.get(item.id);
          if (!local || item.updatedAt > local.updatedAt) {
            await db.paymentApps.put(item);
            pulled += 1;
          }
        }
        for (const item of body.changes.categories) {
          const local = await db.categories.get(item.id);
          if (!local || item.updatedAt > local.updatedAt) {
            await db.categories.put(item);
            pulled += 1;
          }
        }
        for (const item of body.changes.people ?? []) {
          const local = await db.people.get(item.id);
          if (!local || item.updatedAt > local.updatedAt) {
            await db.people.put(item);
            pulled += 1;
          }
        }
        for (const item of body.changes.transactions) {
          const local = await db.transactions.get(item.id);
          // Never overwrite partner-owned shared entries from personal /api/sync
          if (local?.sharedFromPartner) continue;
          const normalizedItem: Transaction = {
            ...item,
            categoryId: item.categoryId ?? undefined,
            appId: item.appId ?? undefined,
            sourceId: item.sourceId ?? undefined,
            friendSharePaise: item.friendSharePaise ?? undefined,
            statementOverride: item.statementOverride ?? undefined,
            refundOf: item.refundOf ?? undefined,
            splitWithId: item.splitWithId ?? undefined,
            deletedAt: item.deletedAt ?? undefined,
          };
          const missingSplitWith =
            Boolean(
              local &&
                !local.splitWithId &&
                normalizedItem.splitWithId &&
                local.updatedAt === normalizedItem.updatedAt,
            );
          const hasNullFriendShare =
            local !== undefined && (local.friendSharePaise as unknown) === null;
          if (!local || normalizedItem.updatedAt > local.updatedAt || missingSplitWith || hasNullFriendShare) {
            await db.transactions.put(normalizedItem);
            pulled += 1;
          }
        }
        for (const item of body.changes.cardStatementMeta) {
          const local = await db.cardStatementMeta.get(item.id);
          if (!local || item.updatedAt > local.updatedAt) {
            await db.cardStatementMeta.put(item);
            pulled += 1;
          }
        }
        for (const item of body.changes.recurringExpenses ?? []) {
          const local = await db.recurringExpenses.get(item.id);
          if (!local || item.updatedAt > local.updatedAt) {
            await db.recurringExpenses.put(item);
            pulled += 1;
          }
        }
        for (const item of body.changes.savingsGoals ?? []) {
          const local = await db.savingsGoals.get(item.id);
          if (!local || item.updatedAt > local.updatedAt) {
            await db.savingsGoals.put(item);
            pulled += 1;
          }
        }
        if (body.changes.settings) {
          const localS = await db.settings.get(SETTINGS_ID);
          if (!localS || body.changes.settings.updatedAt > localS.updatedAt) {
            await db.settings.put({
              id: SETTINGS_ID,
              monthlyBudgetPaise: body.changes.settings.monthlyBudgetPaise,
              flatmateName: body.changes.settings.flatmateName,
              theme: body.changes.settings.theme,
              lastBackupAt: body.changes.settings.lastBackupAt ?? undefined,
              upiId: body.changes.settings.upiId ?? undefined,
              upiQrDataUrl: body.changes.settings.upiQrDataUrl ?? undefined,
              scheduledReminders: body.changes.settings.scheduledReminders ?? undefined,
              updatedAt: body.changes.settings.updatedAt,
            });
            pulled += 1;
          }
        }
      },
    );

    // Multi-member 2-way shared ledger sync
    let sharedPushed = 0;
    let sharedPulled = 0;
    let nextSharedSyncedAt = loadSyncConfig().lastSharedSyncedAt;

    if (currentUser) {
      try {
        const hh = await fetchHouseholdStatus(serverUrl);
        const connections = hh.connections;
        const partnerPersonMap = await syncConnectedPeopleLocally(connections);

        if (connections.length > 0) {
          const allPeople = await db.people.toArray();
          const personById = new Map(allPeople.map((p) => [p.id, p]));
          const connById = new Map(connections.map((c) => [c.id, c]));
          const singleConn = connections.length === 1 ? connections[0]! : null;

          const catNameById = new Map(categories.map((c) => [c.id, c.name]));
          const catIdByLowerName = new Map(
            categories.filter((c) => !c.deletedAt).map((c) => [c.name.toLowerCase(), c.id]),
          );

          const allLocalTxs = await db.transactions.toArray();

          // Send all shareable entries (idempotent on server; avoids clock-skew drops when
          // a phone's clock lags behind the server or a split was created before accepting an invite)
          const outgoingShared = allLocalTxs
            .filter((tx) => isShareableTransaction(tx))
            .map((tx) => {
              const targetPerson = tx.splitWithId ? personById.get(tx.splitWithId) : undefined;
              const matchedConn =
                (targetPerson?.connectionId ? connById.get(targetPerson.connectionId) : undefined) ??
                (singleConn && (!tx.splitWithId || tx.splitWithId === DEFAULT_PERSON_ID)
                  ? singleConn
                  : undefined);

              if (!matchedConn || !matchedConn.partnerUserId) return null;

              // When friendSharePaise equals full amountPaise (multi-split child row or "Me unchecked"),
              // send as only_mine so the partner's phone sees 100% of that entry as owed by them!
              const isFullPartnerShare =
                tx.paidBy === 'me' &&
                tx.friendSharePaise != null &&
                tx.friendSharePaise >= tx.amountPaise;

              return {
                id: tx.id,
                connectionId: matchedConn.id,
                type: tx.type as 'expense' | 'refund' | 'settlement',
                date: tx.date,
                amountPaise: tx.amountPaise,
                merchant: tx.merchant,
                categoryName: tx.categoryId ? catNameById.get(tx.categoryId) ?? null : null,
                paidByUserId: tx.paidBy === 'me' ? currentUser.id : matchedConn.partnerUserId,
                splitMode: isFullPartnerShare ? 'only_mine' : tx.splitMode,
                sharedPaise: isFullPartnerShare ? 0 : tx.sharedPaise,
                note: tx.note,
                createdAt: tx.createdAt,
                updatedAt: tx.updatedAt,
                deletedAt: tx.deletedAt ?? null,
              };
            })
            .filter((item): item is NonNullable<typeof item> => item !== null);

          const sRes = await fetchWithTimeout(
            `${baseUrl(serverUrl)}/api/household/sync`,
            {
              method: 'POST',
              headers: buildAuthHeaders({
                'Content-Type': 'application/json',
                'X-CSRF-Token': token,
              }),
              credentials: 'include',
              // Pull with since=null so clock skew / newly accepted invites never hide partner splits
              body: JSON.stringify({ since: null, entries: outgoingShared }),
            },
            25_000,
          );

          if (sRes.ok) {
            const sBody = (await sRes.json()) as {
              serverTime: string;
              appliedCount: number;
              entries: Array<{
                id: string;
                connectionId: string | null;
                type: 'expense' | 'refund' | 'settlement';
                date: string;
                amountPaise: number;
                merchant: string;
                categoryName: string | null;
                splitMode: 'only_mine' | 'half' | 'partial';
                sharedPaise: number;
                note: string;
                createdAt: string;
                updatedAt: string;
                deletedAt: string | null;
                partnerUserId: string;
                partnerEmail: string | null;
                partnerUsername?: string | null;
                isMine: boolean;
                paidByMe: boolean;
              }>;
            };
            sharedPushed = sBody.appliedCount;
            nextSharedSyncedAt = sBody.serverTime;

            const newIncomingReminders: Array<Parameters<typeof addReminder>[0]> = [];

            await db.transaction('rw', [db.transactions], async () => {
              for (const entry of sBody.entries) {
                if (entry.isMine) continue; // I already own my copy locally
                const local = await db.transactions.get(entry.id);
                const partnerPerson = partnerPersonMap.get(entry.partnerUserId);
                const isNewOrUpdated = !local || entry.updatedAt > local.updatedAt;
                // Self-heal legacy rows that lost sharedFromPartner or splitWithId in older syncs
                const needsRepair = Boolean(
                  local && (!local.sharedFromPartner || local.splitWithId !== partnerPerson?.id),
                );
                if (isNewOrUpdated || needsRepair) {
                  const matchedCatId = entry.categoryName
                    ? catIdByLowerName.get(entry.categoryName.toLowerCase())
                    : undefined;
                  const txRecord: Transaction = {
                    id: entry.id,
                    type: entry.type,
                    date: entry.date,
                    amountPaise: entry.amountPaise,
                    merchant: entry.merchant,
                    categoryId: matchedCatId,
                    paidBy: entry.paidByMe ? 'me' : 'flatmate',
                    appId: undefined,
                    sourceId: undefined,
                    splitMode: entry.splitMode,
                    sharedPaise: entry.sharedPaise,
                    splitWithId: partnerPerson?.id,
                    note: entry.note,
                    sharedFromPartner: true,
                    sharedPartnerEmail: entry.partnerEmail ?? undefined,
                    createdAt: entry.createdAt,
                    updatedAt: entry.updatedAt,
                    deletedAt: entry.deletedAt ?? undefined,
                  };
                  await db.transactions.put(txRecord);
                  sharedPulled += 1;

                  if (!entry.deletedAt && isNewOrUpdated) {
                    const partnerName =
                      partnerPerson?.name ??
                      entry.partnerUsername?.trim() ??
                      displayNameFromEmail(entry.partnerEmail);
                    const impact = computeTransactionImpact(txRecord);
                    const shareNote =
                      entry.type === 'settlement'
                        ? `${partnerName} recorded a settlement of ${formatPaise(entry.amountPaise)}`
                        : impact.balanceDeltaPaise < 0
                          ? `You owe ${formatPaise(Math.abs(impact.balanceDeltaPaise))}`
                          : impact.balanceDeltaPaise > 0
                            ? `${partnerName} owes ${formatPaise(impact.balanceDeltaPaise)}`
                            : formatPaise(entry.amountPaise);
                    newIncomingReminders.push({
                      dedupeKey: `incoming:${entry.id}:${entry.updatedAt}`,
                      kind: entry.type === 'settlement' ? 'settlement' : 'incoming_split',
                      title:
                        entry.type === 'settlement'
                          ? `${partnerName} recorded a settlement`
                          : local
                            ? `${partnerName} updated a split`
                            : `${partnerName} added a split with you`,
                      message:
                        entry.type === 'settlement'
                          ? shareNote
                          : `${entry.merchant || 'Shared expense'} · ${formatPaise(entry.amountPaise)} total · ${shareNote}`,
                      personName: partnerName,
                      merchant: entry.merchant || (entry.type === 'settlement' ? 'Settlement' : 'Shared expense'),
                      date: entry.date,
                      amountPaise: entry.amountPaise,
                      balanceDeltaPaise: impact.balanceDeltaPaise,
                      txId: entry.id,
                    });
                  }
                }
              }
            });

            // Trigger in-app + native browser reminders outside the IndexedDB transaction
            for (const rem of newIncomingReminders) {
              addReminder(rem);
            }
          }
        }
      } catch {
        // Keep personal sync successful even if household endpoint hits a transient error
      }
    }

    markSeeded(db);
    saveSyncConfig({
      serverUrl,
      lastSyncedAt: body.serverTime,
      lastSharedSyncedAt: nextSharedSyncedAt,
    });
    setLiveSyncStatus({
      state: 'idle',
      lastError: null,
      lastSuccessAt: body.serverTime,
      visible: !silent,
    });
    return {
      serverTime: body.serverTime,
      pushed: body.appliedCount,
      pulled,
      sharedPushed,
      sharedPulled,
    };
  })();

  inFlightSync = task;
  try {
    return await task;
  } catch (err) {
    setLiveSyncStatus({
      state: 'error',
      lastError: err instanceof Error ? err.message : 'Sync failed.',
      lastSuccessAt: liveSyncStatus.lastSuccessAt,
      visible: true,
    });
    throw err;
  } finally {
    inFlightSync = null;
    if (pendingResync) {
      pendingResync = false;
      const cfg = loadSyncConfig();
      void runIncrementalSync(serverUrl, cfg.lastSyncedAt, csrfToken, currentUser, {
        silent: false,
      }).catch(() => {
        // Silent retry on next interval
      });
    }
  }
}
