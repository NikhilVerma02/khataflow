import {
  AlertTriangle,
  Database,
  Eraser,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { FancySelect } from '../../components/FancySelect';
import { useToast } from '../../components/Toast';
import { Button, Card, EmptyState, Field, Input, PageHeader } from '../../components/ui';
import { formatPaise } from '../../domain';
import { useAuth } from '../auth/AuthContext';
import {
  adminCreateRow,
  adminCreateUser,
  adminDeleteRow,
  adminDeleteUser,
  adminPurgeAllData,
  adminPurgeUserData,
  adminUpdateRow,
  adminUpdateUser,
  fetchAdminOverview,
  fetchAdminTable,
  fetchAdminUsers,
  type AdminOverview,
  type AdminTableName,
  type AdminUserRow,
} from './adminClient';

type AdminTab = 'users' | AdminTableName;

const TABLE_TABS: Array<{ id: AdminTab; label: string }> = [
  { id: 'users', label: 'Users' },
  { id: 'transactions', label: 'Transactions' },
  { id: 'shared_entries', label: 'Shared Splits' },
  { id: 'household_connections', label: 'Connections' },
  { id: 'payment_sources', label: 'Cards & Banks' },
  { id: 'payment_apps', label: 'Apps' },
  { id: 'categories', label: 'Categories' },
  { id: 'recurring_expenses', label: 'Recurring' },
  { id: 'savings_goals', label: 'Goals' },
];

function summarizeRow(
  table: AdminTableName,
  row: Record<string, unknown>,
  userEmails: Record<string, string>,
): { title: string; subtitle: string; amount?: string; badge?: string } {
  const uid = String(row.user_id ?? row.created_by_user_id ?? row.user_a_id ?? '');
  const owner = userEmails[uid] ?? (uid ? uid.slice(0, 8) : '—');
  const deleted = row.deleted_at ? 'Soft-deleted' : undefined;

  switch (table) {
    case 'transactions':
      return {
        title: String(row.merchant || row.type || 'Transaction'),
        subtitle: `${owner} · ${String(row.date ?? '')} · ${String(row.type ?? '')} · ${String(row.split_mode ?? '')}`,
        amount: formatPaise(Number(row.amount_paise ?? 0)),
        badge: deleted,
      };
    case 'shared_entries':
      return {
        title: String(row.merchant || 'Shared split'),
        subtitle: `By ${userEmails[String(row.created_by_user_id ?? '')] ?? '—'} · ${String(row.date ?? '')} · ${String(row.split_mode ?? '')}`,
        amount: formatPaise(Number(row.amount_paise ?? 0)),
        badge: deleted,
      };
    case 'household_connections':
      return {
        title: `${userEmails[String(row.user_a_id ?? '')] ?? '—'} ↔ ${userEmails[String(row.user_b_id ?? '')] ?? (String(row.invite_email ?? 'Pending'))}`,
        subtitle: `Code: ${String(row.invite_code ?? '')} · Updated ${String(row.updated_at ?? '').slice(0, 10)}`,
        badge: String(row.status ?? ''),
      };
    case 'payment_sources':
      return {
        title: String(row.name ?? 'Source'),
        subtitle: `${owner} · ${String(row.type ?? '')}${row.statement_day ? ` · Stmt day ${row.statement_day}` : ''}`,
        badge: row.archived ? 'Archived' : deleted,
      };
    case 'payment_apps':
      return {
        title: String(row.name ?? 'App'),
        subtitle: owner,
        badge: row.archived ? 'Archived' : deleted,
      };
    case 'categories':
      return {
        title: String(row.name ?? 'Category'),
        subtitle: `${owner}${row.monthly_limit_paise ? ` · Limit ${formatPaise(Number(row.monthly_limit_paise))}` : ''}`,
        badge: row.archived ? 'Archived' : deleted,
      };
    case 'recurring_expenses':
      return {
        title: String(row.name ?? 'Recurring'),
        subtitle: `${owner} · ${String(row.merchant ?? '')} · Next ${String(row.next_due_date ?? '')}`,
        amount: formatPaise(Number(row.amount_paise ?? 0)),
        badge: row.active ? 'Active' : 'Paused',
      };
    case 'savings_goals':
      return {
        title: String(row.name ?? 'Goal'),
        subtitle: `${owner} · Saved ${formatPaise(Number(row.saved_paise ?? 0))} of ${formatPaise(Number(row.target_paise ?? 0))}`,
        badge: row.archived ? 'Archived' : deleted,
      };
  }
}

export function AdminPage() {
  const { user, serverUrl } = useAuth();
  const { showToast } = useToast();

  const [tab, setTab] = useState<AdminTab>('users');
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [userEmails, setUserEmails] = useState<Record<string, string>>({});
  const [filterUserId, setFilterUserId] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // User Create / Edit modal state
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<AdminUserRow | null>(null);
  const [uEmail, setUEmail] = useState('');
  const [uPassword, setUPassword] = useState('');
  const [uIsAdmin, setUIsAdmin] = useState(false);

  // Generic JSON Record Create / Edit modal state
  const [rowModalOpen, setRowModalOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<Record<string, unknown> | null>(null);
  const [rowJson, setRowJson] = useState('');

  // Danger purge-all modal
  const [purgeAllOpen, setPurgeAllOpen] = useState(false);
  const [purgeConfirmText, setPurgeConfirmText] = useState('');

  const loadOverviewAndUsers = useCallback(async () => {
    const [ov, us] = await Promise.all([
      fetchAdminOverview(serverUrl),
      fetchAdminUsers(serverUrl),
    ]);
    setOverview(ov);
    setUsers(us);
  }, [serverUrl]);

  const loadCurrentTab = useCallback(async () => {
    if (!user?.isAdmin) return;
    setLoading(true);
    setError('');
    try {
      await loadOverviewAndUsers();
      if (tab !== 'users') {
        const res = await fetchAdminTable(serverUrl, tab, filterUserId || undefined);
        setRows(res.rows);
        setUserEmails(res.userEmails);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load admin data.');
    } finally {
      setLoading(false);
    }
  }, [user?.isAdmin, loadOverviewAndUsers, tab, serverUrl, filterUserId]);

  useEffect(() => {
    void loadCurrentTab();
  }, [loadCurrentTab]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) => u.email.toLowerCase().includes(q) || u.id.toLowerCase().includes(q),
    );
  }, [users, search]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => JSON.stringify(r).toLowerCase().includes(q));
  }, [rows, search]);

  if (!user?.isAdmin) {
    return (
      <Card className="max-w-lg mx-auto my-12 text-center space-y-4 py-10">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-danger-soft text-danger">
          <Shield className="h-6 w-6" />
        </div>
        <h1 className="text-xl font-bold">Admin access required</h1>
        <p className="text-sm text-ink-muted">
          Please sign in with an administrator account to access permanent CRUD management.
        </p>
        <Link to="/">
          <Button variant="secondary">Back to Home</Button>
        </Link>
      </Card>
    );
  }

  const openCreateUser = () => {
    setEditingUser(null);
    setUEmail('');
    setUPassword('');
    setUIsAdmin(false);
    setUserModalOpen(true);
  };

  const openEditUser = (u: AdminUserRow) => {
    setEditingUser(u);
    setUEmail(u.email);
    setUPassword('');
    setUIsAdmin(u.isAdmin);
    setUserModalOpen(true);
  };

  const handleSaveUser = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      if (editingUser) {
        await adminUpdateUser(serverUrl, user.csrfToken, editingUser.id, {
          email: uEmail.trim(),
          password: uPassword.trim() || undefined,
          isAdmin: uIsAdmin,
        });
        showToast({ message: `Updated ${uEmail.trim()}`, tone: 'success' });
      } else {
        await adminCreateUser(serverUrl, user.csrfToken, {
          email: uEmail.trim(),
          password: uPassword,
          isAdmin: uIsAdmin,
        });
        showToast({ message: `Created user ${uEmail.trim()}`, tone: 'success' });
      }
      setUserModalOpen(false);
      await loadCurrentTab();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save user.');
    }
  };

  const handleDeleteUser = async (u: AdminUserRow) => {
    if (
      !window.confirm(
        `PERMANENTLY DELETE user "${u.email}" and ALL their data (transactions, splits, cards, connections)? This cannot be undone.`,
      )
    ) {
      return;
    }
    try {
      const res = await adminDeleteUser(serverUrl, user.csrfToken, u.id);
      showToast({
        message: `Permanently deleted ${u.email} (${res.deletedRecords} records removed)`,
        tone: 'success',
      });
      await loadCurrentTab();
    } catch (err) {
      showToast({ message: err instanceof Error ? err.message : 'Delete failed', tone: 'danger' });
    }
  };

  const handlePurgeUser = async (u: AdminUserRow) => {
    if (
      !window.confirm(
        `PERMANENTLY WIPE all synced records for "${u.email}"? (Their login account stays.)`,
      )
    ) {
      return;
    }
    try {
      const res = await adminPurgeUserData(serverUrl, user.csrfToken, u.id);
      showToast({
        message: `Wiped ${res.deletedRecords} records for ${u.email}`,
        tone: 'success',
      });
      await loadCurrentTab();
    } catch (err) {
      showToast({ message: err instanceof Error ? err.message : 'Purge failed', tone: 'danger' });
    }
  };

  const openEditRow = (row: Record<string, unknown>) => {
    setEditingRow(row);
    setRowJson(JSON.stringify(row, null, 2));
    setRowModalOpen(true);
  };

  const openCreateRow = () => {
    if (tab === 'users') return;
    setEditingRow(null);
    const sampleUserId = filterUserId || users[0]?.id || user.id;
    const templates: Record<AdminTableName, Record<string, unknown>> = {
      transactions: {
        user_id: sampleUserId,
        type: 'expense',
        date: new Date().toISOString().slice(0, 10),
        amount_paise: 10000,
        merchant: 'Sample',
        paid_by: 'me',
        split_mode: 'only_mine',
        shared_paise: 0,
        note: '',
      },
      shared_entries: {
        connection_id: '',
        created_by_user_id: sampleUserId,
        paid_by_user_id: sampleUserId,
        type: 'expense',
        date: new Date().toISOString().slice(0, 10),
        amount_paise: 10000,
        merchant: 'Shared sample',
        split_mode: 'half',
        shared_paise: 10000,
        note: '',
      },
      household_connections: {
        user_a_id: sampleUserId,
        user_b_id: null,
        invite_email: null,
        invite_code: `ADM-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        status: 'pending',
      },
      payment_sources: {
        user_id: sampleUserId,
        name: 'New Card',
        type: 'credit_card',
        statement_day: 14,
        due_day: 2,
        archived: false,
      },
      payment_apps: { user_id: sampleUserId, name: 'UPI App', archived: false },
      categories: { user_id: sampleUserId, name: 'Category', monthly_limit_paise: null, archived: false },
      recurring_expenses: {
        user_id: sampleUserId,
        name: 'Rent',
        merchant: 'Landlord',
        amount_paise: 1000000,
        paid_by: 'me',
        split_mode: 'only_mine',
        shared_paise: 0,
        frequency: 'monthly',
        day_of_month: 1,
        next_due_date: new Date().toISOString().slice(0, 10),
        note: '',
        active: true,
      },
      savings_goals: {
        user_id: sampleUserId,
        name: 'Goal',
        target_paise: 500000,
        saved_paise: 0,
        note: '',
        archived: false,
      },
    };
    setRowJson(JSON.stringify(templates[tab], null, 2));
    setRowModalOpen(true);
  };

  const handleSaveRow = async (e: FormEvent) => {
    e.preventDefault();
    if (tab === 'users') return;
    setError('');
    try {
      const parsed = JSON.parse(rowJson) as Record<string, unknown>;
      if (editingRow) {
        const recId = String(editingRow.id ?? editingRow.user_id ?? '');
        const ownerId =
          typeof editingRow.user_id === 'string' ? editingRow.user_id : undefined;
        await adminUpdateRow(serverUrl, user.csrfToken, tab, recId, parsed, ownerId);
        showToast({ message: 'Record updated permanently', tone: 'success' });
      } else {
        await adminCreateRow(serverUrl, user.csrfToken, tab, parsed);
        showToast({ message: 'Record created', tone: 'success' });
      }
      setRowModalOpen(false);
      await loadCurrentTab();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid JSON or save failed.');
    }
  };

  const handleDeleteRow = async (row: Record<string, unknown>) => {
    if (tab === 'users') return;
    const recId = String(row.id ?? row.user_id ?? '');
    const ownerId = typeof row.user_id === 'string' ? row.user_id : undefined;
    if (
      !window.confirm(
        `PERMANENTLY DELETE record "${recId}" from ${tab}? This cannot be undone.`,
      )
    ) {
      return;
    }
    try {
      await adminDeleteRow(serverUrl, user.csrfToken, tab, recId, ownerId);
      showToast({ message: `Permanently deleted from ${tab}`, tone: 'success' });
      await loadCurrentTab();
    } catch (err) {
      showToast({ message: err instanceof Error ? err.message : 'Delete failed', tone: 'danger' });
    }
  };

  const handlePurgeAll = async () => {
    if (purgeConfirmText !== 'DELETE_ALL') return;
    try {
      await adminPurgeAllData(serverUrl, user.csrfToken);
      setPurgeAllOpen(false);
      setPurgeConfirmText('');
      showToast({ message: 'All non-admin users and data permanently deleted', tone: 'success' });
      await loadCurrentTab();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Purge failed.');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Super Admin"
        title="Admin Console"
        subtitle="Full permanent CRUD access across every user and database table — no DB tool needed."
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" disabled={loading} onClick={() => void loadCurrentTab()}>
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                setPurgeConfirmText('');
                setPurgeAllOpen(true);
              }}
            >
              <Eraser className="h-4 w-4" />
              Wipe all data
            </Button>
          </div>
        }
      />

      {/* Live DB Overview Strip */}
      {overview && (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
          {[
            { label: 'Users', val: overview.users },
            { label: 'Transactions', val: overview.transactions },
            { label: 'Shared splits', val: overview.sharedEntries },
            { label: 'Connections', val: overview.connections },
            { label: 'Cards / Banks', val: overview.paymentSources },
            { label: 'Goals / Rec', val: overview.savingsGoals + overview.recurringExpenses },
          ].map((stat) => (
            <Card key={stat.label} className="p-4">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-soft">
                {stat.label}
              </p>
              <p className="text-2xl font-bold tabular mt-1">{stat.val}</p>
            </Card>
          ))}
        </div>
      )}

      {error && (
        <p role="alert" className="rounded-2xl bg-danger-soft text-danger px-4 py-3 text-xs font-medium">
          {error}
        </p>
      )}

      {/* Navigation Tabs + Search + Create */}
      <Card className="space-y-4">
        <div className="flex flex-wrap gap-1.5 pb-3 border-b border-line">
          {TABLE_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                setSearch('');
              }}
              className={`min-h-[38px] rounded-xl px-3.5 text-xs font-semibold transition-all cursor-pointer ${
                tab === t.id
                  ? 'bg-accent text-accent-contrast shadow-sm'
                  : 'bg-surface-subtle text-ink-muted hover:text-ink'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
          <div className="flex flex-col sm:flex-row gap-2.5 flex-1">
            <div className="relative flex-1 max-w-sm">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-soft" />
              <Input
                placeholder={`Search ${tab.replace('_', ' ')}…`}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-10"
              />
            </div>

            {tab !== 'users' && (
              <div className="w-full sm:w-60">
                <FancySelect
                  value={filterUserId}
                  onChange={setFilterUserId}
                  placeholder="All users"
                  options={[
                    { value: '', label: 'All users', icon: <Users className="h-4 w-4" /> },
                    ...users.map((u) => ({
                      value: u.id,
                      label: u.email,
                      badge: u.isAdmin ? 'Admin' : undefined,
                      badgeTone: 'accent' as const,
                    })),
                  ]}
                />
              </div>
            )}
          </div>

          <Button onClick={tab === 'users' ? openCreateUser : openCreateRow}>
            {tab === 'users' ? <UserPlus className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            {tab === 'users' ? 'Add user' : 'Create record'}
          </Button>
        </div>

        {/* Users Table */}
        {tab === 'users' ? (
          filteredUsers.length === 0 ? (
            <EmptyState
              icon={<Users className="h-6 w-6" />}
              title="No users found"
              description="Adjust your search or create a new user account."
            />
          ) : (
            <div className="divide-y divide-line">
              {filteredUsers.map((u) => (
                <div
                  key={u.id}
                  className="py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-bold text-ink truncate">
                        {u.username ? `${u.username}` : u.email}
                      </p>
                      {u.username && (
                        <span className="text-xs text-ink-soft truncate">{u.email}</span>
                      )}
                      {u.isAdmin && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft text-accent-ink px-2 py-0.5 text-[10px] font-bold">
                          <Shield className="h-3 w-3" />
                          Admin
                        </span>
                      )}
                      {u.id === user.id && (
                        <span className="rounded-full bg-surface-subtle text-ink-soft px-2 py-0.5 text-[10px] font-semibold">
                          You
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-ink-muted mt-0.5 tabular">
                      {u.transactionCount} transactions · {u.sharedEntryCount} shared splits ·{' '}
                      {u.connectionCount} connections · ID: {u.id.slice(0, 12)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <Button
                      variant="secondary"
                      className="min-h-[34px] text-xs px-2.5"
                      onClick={() => {
                        setFilterUserId(u.id);
                        setTab('transactions');
                      }}
                    >
                      <Database className="h-3.5 w-3.5" />
                      Data
                    </Button>
                    <Button
                      variant="secondary"
                      className="min-h-[34px] text-xs px-2.5"
                      onClick={() => openEditUser(u)}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </Button>
                    <Button
                      variant="ghost"
                      className="min-h-[34px] text-xs px-2.5 text-warn hover:bg-warn-soft"
                      onClick={() => void handlePurgeUser(u)}
                    >
                      <Eraser className="h-3.5 w-3.5" />
                      Wipe data
                    </Button>
                    {u.id !== user.id && (
                      <Button
                        variant="danger"
                        className="min-h-[34px] text-xs px-2.5"
                        onClick={() => void handleDeleteUser(u)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )
        ) : filteredRows.length === 0 ? (
          <EmptyState
            icon={<Database className="h-6 w-6" />}
            title={`No ${tab.replace('_', ' ')} records`}
            description="No rows match the current filter."
          />
        ) : (
          <div className="divide-y divide-line">
            {filteredRows.map((row, idx) => {
              const summary = summarizeRow(tab, row, userEmails);
              const recId = String(row.id ?? row.user_id ?? idx);
              return (
                <div
                  key={`${recId}-${String(row.user_id ?? idx)}`}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-ink truncate">{summary.title}</p>
                      {summary.badge && (
                        <span className="rounded-full bg-surface-subtle text-ink-muted px-2 py-0.5 text-[10px] font-bold">
                          {summary.badge}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-ink-muted truncate mt-0.5">{summary.subtitle}</p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {summary.amount && (
                      <span className="text-sm font-bold tabular text-ink mr-1">
                        {summary.amount}
                      </span>
                    )}
                    <Button
                      variant="secondary"
                      className="min-h-[34px] text-xs px-2.5"
                      onClick={() => openEditRow(row)}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </Button>
                    <Button
                      variant="danger"
                      className="min-h-[34px] text-xs px-2.5"
                      onClick={() => void handleDeleteRow(row)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* User Create / Edit Modal */}
      {userModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleSaveUser(e)}
            className="w-full max-w-md rounded-3xl border border-line bg-surface-elevated p-6 space-y-4 shadow-2xl animate-enter"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">{editingUser ? 'Edit user' : 'Create user'}</h2>
              <button
                type="button"
                onClick={() => setUserModalOpen(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-ink-muted hover:bg-surface-subtle cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <Field label="Email or username" htmlFor="adm-u-email">
              <Input
                id="adm-u-email"
                required
                value={uEmail}
                onChange={(e) => setUEmail(e.target.value)}
              />
            </Field>
            <Field
              label={editingUser ? 'New password (leave blank to keep)' : 'Password (min 6 chars)'}
              htmlFor="adm-u-pass"
            >
              <Input
                id="adm-u-pass"
                type="password"
                required={!editingUser}
                minLength={editingUser ? 0 : 6}
                value={uPassword}
                onChange={(e) => setUPassword(e.target.value)}
              />
            </Field>
            <label className="flex items-center gap-2.5 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={uIsAdmin}
                onChange={(e) => setUIsAdmin(e.target.checked)}
                className="h-4 w-4 accent-teal-600"
              />
              <span>Grant Admin privileges</span>
            </label>
            <div className="flex gap-2 justify-end pt-2">
              <Button variant="secondary" onClick={() => setUserModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">{editingUser ? 'Save changes' : 'Create user'}</Button>
            </div>
          </form>
        </div>
      )}

      {/* Record Create / Edit JSON Modal */}
      {rowModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleSaveRow(e)}
            className="w-full max-w-xl rounded-3xl border border-line bg-surface-elevated p-6 space-y-4 shadow-2xl animate-enter"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">
                {editingRow ? `Edit ${tab} record` : `Create ${tab} record`}
              </h2>
              <button
                type="button"
                onClick={() => setRowModalOpen(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-ink-muted hover:bg-surface-subtle cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <Field
              label="Record JSON"
              htmlFor="adm-row-json"
              hint="Amounts are in integer paise (₹1 = 100 paise). Edits apply immediately to the database."
            >
              <textarea
                id="adm-row-json"
                rows={13}
                value={rowJson}
                onChange={(e) => setRowJson(e.target.value)}
                className="w-full rounded-2xl border border-line bg-surface-subtle p-3.5 font-mono text-xs text-ink outline-none focus:border-accent"
              />
            </Field>
            <div className="flex gap-2 justify-end">
              <Button variant="secondary" onClick={() => setRowModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">{editingRow ? 'Save record' : 'Create record'}</Button>
            </div>
          </form>
        </div>
      )}

      {/* Purge All Confirmation Modal */}
      {purgeAllOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-3xl border border-danger/40 bg-surface-elevated p-6 space-y-4 shadow-2xl animate-enter">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-danger-soft text-danger">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-danger">Wipe ALL database data?</h2>
                <p className="text-xs text-ink-muted mt-1 leading-relaxed">
                  This permanently deletes every non-admin user and every transaction, split, connection, card, app, category, recurring rule, and goal from the database. Your admin account stays intact.
                </p>
              </div>
            </div>
            <Field label='Type "DELETE_ALL" to confirm' htmlFor="purge-confirm">
              <Input
                id="purge-confirm"
                placeholder="DELETE_ALL"
                value={purgeConfirmText}
                onChange={(e) => setPurgeConfirmText(e.target.value)}
                className="font-mono"
              />
            </Field>
            <div className="flex gap-2 justify-end">
              <Button variant="secondary" onClick={() => setPurgeAllOpen(false)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                disabled={purgeConfirmText !== 'DELETE_ALL'}
                onClick={() => void handlePurgeAll()}
              >
                Permanently wipe all
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
