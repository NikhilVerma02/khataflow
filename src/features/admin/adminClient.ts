import { buildAuthHeaders } from '../sync/syncClient';

export interface AdminOverview {
  users: number;
  sessions: number;
  transactions: number;
  sharedEntries: number;
  connections: number;
  paymentSources: number;
  paymentApps: number;
  categories: number;
  recurringExpenses: number;
  savingsGoals: number;
}

export interface AdminUserRow {
  id: string;
  email: string;
  username?: string | null;
  isAdmin: boolean;
  createdAt: string;
  updatedAt: string;
  transactionCount: number;
  sharedEntryCount: number;
  connectionCount: number;
}

export type AdminTableName =
  | 'transactions'
  | 'shared_entries'
  | 'household_connections'
  | 'payment_sources'
  | 'payment_apps'
  | 'categories'
  | 'recurring_expenses'
  | 'savings_goals';

export interface AdminTableResponse {
  table: AdminTableName;
  rows: Array<Record<string, unknown>>;
  userEmails: Record<string, string>;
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

export async function fetchAdminOverview(serverUrl: string): Promise<AdminOverview> {
  const res = await fetch(`${baseUrl(serverUrl)}/api/admin/overview`, {
    credentials: 'include',
    headers: buildAuthHeaders(),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as AdminOverview;
}

export async function fetchAdminUsers(serverUrl: string): Promise<AdminUserRow[]> {
  const res = await fetch(`${baseUrl(serverUrl)}/api/admin/users`, {
    credentials: 'include',
    headers: buildAuthHeaders(),
  });
  if (!res.ok) throw new Error(await parseError(res));
  const data = (await res.json()) as { users: AdminUserRow[] };
  return data.users;
}

export async function adminCreateUser(
  serverUrl: string,
  csrfToken: string,
  payload: { email: string; password: string; isAdmin: boolean },
): Promise<void> {
  const res = await fetch(`${baseUrl(serverUrl)}/api/admin/users`, {
    method: 'POST',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }),
    credentials: 'include',
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseError(res));
}

export async function adminUpdateUser(
  serverUrl: string,
  csrfToken: string,
  userId: string,
  payload: { email?: string; password?: string; isAdmin?: boolean },
): Promise<void> {
  const res = await fetch(`${baseUrl(serverUrl)}/api/admin/users/${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }),
    credentials: 'include',
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseError(res));
}

export async function adminDeleteUser(
  serverUrl: string,
  csrfToken: string,
  userId: string,
): Promise<{ deletedRecords: number }> {
  const res = await fetch(`${baseUrl(serverUrl)}/api/admin/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
    headers: buildAuthHeaders({ 'X-CSRF-Token': csrfToken }),
    credentials: 'include',
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as { deletedRecords: number };
}

export async function adminPurgeUserData(
  serverUrl: string,
  csrfToken: string,
  userId: string,
): Promise<{ deletedRecords: number }> {
  const res = await fetch(
    `${baseUrl(serverUrl)}/api/admin/users/${encodeURIComponent(userId)}/purge-data`,
    {
      method: 'DELETE',
      headers: buildAuthHeaders({ 'X-CSRF-Token': csrfToken }),
      credentials: 'include',
    },
  );
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as { deletedRecords: number };
}

export async function fetchAdminTable(
  serverUrl: string,
  table: AdminTableName,
  userId?: string,
): Promise<AdminTableResponse> {
  const qs = userId ? `?userId=${encodeURIComponent(userId)}` : '';
  const res = await fetch(`${baseUrl(serverUrl)}/api/admin/tables/${table}${qs}`, {
    credentials: 'include',
    headers: buildAuthHeaders(),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as AdminTableResponse;
}

export async function adminCreateRow(
  serverUrl: string,
  csrfToken: string,
  table: AdminTableName,
  payload: Record<string, unknown>,
): Promise<void> {
  const res = await fetch(`${baseUrl(serverUrl)}/api/admin/tables/${table}`, {
    method: 'POST',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }),
    credentials: 'include',
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseError(res));
}

export async function adminUpdateRow(
  serverUrl: string,
  csrfToken: string,
  table: AdminTableName,
  recordId: string,
  payload: Record<string, unknown>,
  userId?: string,
): Promise<void> {
  const qs = userId ? `?userId=${encodeURIComponent(userId)}` : '';
  const res = await fetch(
    `${baseUrl(serverUrl)}/api/admin/tables/${table}/${encodeURIComponent(recordId)}${qs}`,
    {
      method: 'PUT',
      headers: buildAuthHeaders({ 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }),
      credentials: 'include',
      body: JSON.stringify(payload),
    },
  );
  if (!res.ok) throw new Error(await parseError(res));
}

export async function adminDeleteRow(
  serverUrl: string,
  csrfToken: string,
  table: AdminTableName,
  recordId: string,
  userId?: string,
): Promise<void> {
  const qs = userId ? `?userId=${encodeURIComponent(userId)}` : '';
  const res = await fetch(
    `${baseUrl(serverUrl)}/api/admin/tables/${table}/${encodeURIComponent(recordId)}${qs}`,
    {
      method: 'DELETE',
      headers: buildAuthHeaders({ 'X-CSRF-Token': csrfToken }),
      credentials: 'include',
    },
  );
  if (!res.ok) throw new Error(await parseError(res));
}

export async function adminPurgeAllData(
  serverUrl: string,
  csrfToken: string,
): Promise<void> {
  const res = await fetch(`${baseUrl(serverUrl)}/api/admin/purge-all`, {
    method: 'DELETE',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }),
    credentials: 'include',
    body: JSON.stringify({ confirm: 'DELETE_ALL' }),
  });
  if (!res.ok) throw new Error(await parseError(res));
}
