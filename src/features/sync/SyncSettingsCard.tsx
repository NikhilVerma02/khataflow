import {
  Check,
  Cloud,
  Copy,
  Download,
  LogOut,
  RefreshCw,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useToast } from '../../components/Toast';
import { Button, Card, Field, Input } from '../../components/ui';
import { formatUserError } from '../../data';
import { formatDisplayDate, getTodayLocalDate } from '../../domain';
import { useAuth } from '../auth/AuthContext';
import {
  acceptHouseholdInvite,
  authLogin,
  authRegister,
  createHouseholdInvite,
  deleteServerAccount,
  disconnectHousehold,
  downloadServerExport,
  fetchCurrentUser,
  fetchHouseholdStatus,
  loadSyncConfig,
  runIncrementalSync,
  saveSyncConfig,
  syncConnectedPeopleLocally,
  type HouseholdStatus,
  type SyncUser,
} from './syncClient';

/**
 * Optional Phase 6 & 8 Account, Multi-device Sync & 1-to-1 Splitwise-style Flatmate Link card.
 * Local-only mode works completely without signing in.
 */
export function SyncSettingsCard() {
  const { showToast } = useToast();
  const { signOut: authSignOut, signOutAll: authSignOutAll } = useAuth();
  const [serverUrl, setServerUrl] = useState(() => loadSyncConfig().serverUrl);
  const [lastSyncedAt, setLastSyncedAt] = useState(() => loadSyncConfig().lastSyncedAt);
  const [user, setUser] = useState<SyncUser | null>(null);
  const [household, setHousehold] = useState<HouseholdStatus | null>(null);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [acceptCode, setAcceptCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const refreshHousehold = useCallback(async (url: string) => {
    try {
      const hh = await fetchHouseholdStatus(url);
      setHousehold(hh);
      await syncConnectedPeopleLocally(hh.connections);
    } catch {
      setHousehold(null);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetchCurrentUser(serverUrl)
      .then((u) => {
        if (!active) return;
        setUser(u);
        if (u) void refreshHousehold(serverUrl);
      })
      .catch(() => {
        // Silent when no sync server is running (offline-only mode is normal)
      });
    return () => {
      active = false;
    };
  }, [serverUrl, refreshHousehold]);

  const handleAuth = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      saveSyncConfig({
        serverUrl,
        lastSyncedAt,
        lastSharedSyncedAt: loadSyncConfig().lastSharedSyncedAt,
      });
      const u =
        mode === 'register'
          ? await authRegister(serverUrl, email.trim(), password)
          : await authLogin(serverUrl, email.trim(), password);
      setUser(u);
      setPassword('');
      await refreshHousehold(serverUrl);
      showToast({
        message: mode === 'register' ? 'Account created & signed in' : 'Signed in',
        tone: 'success',
      });
    } catch (err) {
      setError(formatUserError(err, 'Authentication failed.'));
    } finally {
      setBusy(false);
    }
  };

  const handleSyncNow = async () => {
    if (!user) return;
    setError('');
    setBusy(true);
    try {
      const res = await runIncrementalSync(serverUrl, lastSyncedAt, user.csrfToken, user);
      setLastSyncedAt(res.serverTime);
      await refreshHousehold(serverUrl);
      const sharedPart =
        res.sharedPushed > 0 || res.sharedPulled > 0
          ? ` · Shared: ↑${res.sharedPushed} ↓${res.sharedPulled}`
          : '';
      showToast({
        message: `Synced (↑${res.pushed} ↓${res.pulled}${sharedPart})`,
        tone: 'success',
      });
    } catch (err) {
      setError(formatUserError(err, 'Sync failed.'));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateInvite = async () => {
    if (!user) return;
    setError('');
    setBusy(true);
    try {
      const inv = await createHouseholdInvite(serverUrl, inviteEmail, user.csrfToken);
      setInviteEmail('');
      await refreshHousehold(serverUrl);
      showToast({ message: `Invite code created: ${inv.inviteCode}`, tone: 'success' });
    } catch (err) {
      setError(formatUserError(err, 'Could not create invite.'));
    } finally {
      setBusy(false);
    }
  };

  const handleAcceptInvite = async (payload: { inviteCode?: string; connectionId?: string }) => {
    if (!user) return;
    setError('');
    setBusy(true);
    try {
      const conn = await acceptHouseholdInvite(serverUrl, payload, user.csrfToken);
      setAcceptCode('');
      saveSyncConfig({ serverUrl, lastSyncedAt, lastSharedSyncedAt: null });
      await runIncrementalSync(serverUrl, lastSyncedAt, user.csrfToken, user);
      await refreshHousehold(serverUrl);
      showToast({
        message: `Connected with ${conn.partnerEmail ?? 'member'}! Splits sync both ways.`,
        tone: 'success',
      });
    } catch (err) {
      setError(formatUserError(err, 'Could not accept invite.'));
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async (connectionId?: string) => {
    if (!user) return;
    setError('');
    setBusy(true);
    try {
      await disconnectHousehold(serverUrl, user.csrfToken, connectionId);
      saveSyncConfig({ serverUrl, lastSyncedAt, lastSharedSyncedAt: null });
      await refreshHousehold(serverUrl);
      showToast({ message: 'Disconnected from shared ledger', tone: 'success' });
    } catch (err) {
      setError(formatUserError(err, 'Could not disconnect.'));
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    setBusy(true);
    try {
      await authSignOut();
      setUser(null);
      setHousehold(null);
      showToast({ message: 'Signed out', tone: 'success' });
    } catch (err) {
      setError(formatUserError(err, 'Could not sign out.'));
    } finally {
      setBusy(false);
    }
  };

  const handleLogoutAll = async () => {
    if (!window.confirm('Sign out from ALL devices (phones & laptops) and disable push on them?')) {
      return;
    }
    setBusy(true);
    try {
      await authSignOutAll();
      setUser(null);
      setHousehold(null);
      showToast({ message: 'Signed out from all devices', tone: 'success' });
    } catch (err) {
      setError(formatUserError(err, 'Could not sign out all devices.'));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAccount = async () => {
    setBusy(true);
    try {
      await deleteServerAccount(serverUrl, user?.csrfToken);
      setUser(null);
      setHousehold(null);
      setLastSyncedAt(null);
      saveSyncConfig({ serverUrl, lastSyncedAt: null, lastSharedSyncedAt: null });
      setConfirmDelete(false);
      showToast({ message: 'Cloud account and data deleted', tone: 'success' });
    } catch (err) {
      setError(formatUserError(err, 'Could not delete account.'));
    } finally {
      setBusy(false);
    }
  };

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      showToast({ message: `Copied code ${code}`, tone: 'success' });
    } catch {
      showToast({ message: `Code: ${code}` });
    }
  };

  return (
    <Card className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold inline-flex items-center gap-2">
            <Cloud className="h-4 w-4 text-accent-ink" />
            Cloud Sync &amp; Account (Optional)
          </h2>
          <p className="text-xs text-ink-muted mt-0.5">
            Sync across phone &amp; laptop and link with your flatmate so split expenses appear on both phones.
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
            user ? 'bg-accent-soft text-accent-ink' : 'bg-surface-subtle text-ink-muted'
          }`}
        >
          {user ? 'Signed in' : 'Local only'}
        </span>
      </div>

      <Field label="Sync server URL" htmlFor="sync-url">
        <Input
          id="sync-url"
          placeholder="https://api.yourdomain.example"
          value={serverUrl}
          onChange={(e) => setServerUrl(e.target.value)}
        />
      </Field>

      {!user ? (
        <form onSubmit={(e) => void handleAuth(e)} className="space-y-3">
          <div className="inline-flex rounded-xl bg-surface-subtle p-1 gap-1">
            <button
              type="button"
              onClick={() => setMode('login')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                mode === 'login' ? 'bg-surface text-ink shadow-xs' : 'text-ink-muted'
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => setMode('register')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                mode === 'register' ? 'bg-surface text-ink shadow-xs' : 'text-ink-muted'
              }`}
            >
              Create account
            </button>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Email" htmlFor="sync-email">
              <Input
                id="sync-email"
                type="email"
                required
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
            <Field label="Password (min 8 chars)" htmlFor="sync-password">
              <Input
                id="sync-password"
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
          </div>
          {error && <p className="text-xs font-medium text-danger">{error}</p>}
          <Button type="submit" disabled={busy}>
            {busy ? 'Please wait…' : mode === 'register' ? 'Create account' : 'Sign in'}
          </Button>
        </form>
      ) : (
        <div className="space-y-5">
          <div className="rounded-2xl bg-surface-subtle p-3.5 text-sm">
            <p className="font-semibold text-ink">{user.email}</p>
            <p className="text-xs text-ink-muted mt-0.5">
              {lastSyncedAt
                ? `Last synced: ${formatDisplayDate(getTodayLocalDate(new Date(lastSyncedAt)))}`
                : 'Not synced yet — click Sync now to upload your ledger.'}
            </p>
          </div>

          {error && <p className="text-xs font-medium text-danger">{error}</p>}

          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => void handleSyncNow()}>
              <RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} />
              Sync now
            </Button>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => void downloadServerExport(serverUrl)}
            >
              <Download className="h-4 w-4" />
              Export cloud data
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => void handleLogout()}>
              <LogOut className="h-4 w-4" />
              Sign out
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => void handleLogoutAll()}>
              Sign out all devices
            </Button>
          </div>

          {/* Multi-member Shared Ledger */}
          <div className="pt-4 border-t border-line space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold inline-flex items-center gap-2">
                  <Users className="h-4 w-4 text-accent-ink" />
                  Connected members (2-way splits)
                </h3>
                <p className="text-xs text-ink-muted mt-0.5">
                  Splits sync automatically both ways. Private expenses, cards, apps, budgets, and goals stay strictly hidden.
                </p>
              </div>
              <Link
                to="/people"
                className="shrink-0 text-xs font-semibold text-accent-ink hover:underline"
              >
                Manage on People
              </Link>
            </div>

            {(household?.connections ?? []).length > 0 && (
              <div className="space-y-2">
                {(household?.connections ?? []).map((conn) => (
                  <div
                    key={conn.id}
                    className="rounded-2xl border border-accent/35 bg-accent-soft/40 p-3.5 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <p className="text-[11px] font-semibold text-accent-ink uppercase tracking-wide">
                        Connected (2-way)
                      </p>
                      <p className="text-sm font-bold text-ink mt-0.5">{conn.partnerEmail}</p>
                    </div>
                    <Button
                      variant="secondary"
                      className="min-h-[36px] text-xs px-3"
                      disabled={busy}
                      onClick={() => void handleDisconnect(conn.id)}
                    >
                      <X className="h-3.5 w-3.5" />
                      Disconnect
                    </Button>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-3">
                {/* Pending incoming invites */}
                {(household?.pendingIncoming ?? []).map((inc) => (
                  <div
                    key={inc.id}
                    className="rounded-2xl border border-accent/35 bg-accent-soft/40 p-3.5 flex flex-wrap items-center justify-between gap-2"
                  >
                    <p className="text-xs font-medium text-ink">
                      Pending invite from <strong>{inc.partnerEmail ?? 'a member'}</strong>
                    </p>
                    <Button
                      className="min-h-[36px] text-xs px-3"
                      disabled={busy}
                      onClick={() => void handleAcceptInvite({ connectionId: inc.id })}
                    >
                      <Check className="h-3.5 w-3.5" />
                      Accept
                    </Button>
                  </div>
                ))}

                {/* Pending outgoing invites */}
                {(household?.pendingOutgoing ?? []).map((out) => (
                  <div
                    key={out.id}
                    className="rounded-2xl border border-line bg-surface-subtle p-3.5 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="text-xs">
                      <p className="font-semibold text-ink">
                        Share invite code: <span className="font-mono text-accent-ink">{out.inviteCode}</span>
                      </p>
                      {out.inviteEmail && (
                        <p className="text-ink-muted mt-0.5">For {out.inviteEmail}</p>
                      )}
                    </div>
                    <div className="flex gap-1.5">
                      <Button
                        variant="secondary"
                        className="min-h-[34px] text-xs px-2.5"
                        onClick={() => void copyCode(out.inviteCode)}
                      >
                        <Copy className="h-3.5 w-3.5" />
                        Copy
                      </Button>
                      <Button
                        variant="ghost"
                        className="min-h-[34px] text-xs px-2.5"
                        onClick={() => void handleDisconnect(out.id)}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                ))}

                {/* Invite or Join forms */}
                <div className="grid sm:grid-cols-2 gap-3">
                  <div className="rounded-2xl bg-surface-subtle/60 border border-line p-3.5 space-y-2.5">
                    <p className="text-xs font-semibold text-ink">Invite a member</p>
                    <Input
                      aria-label="Member email (optional)"
                      type="email"
                      placeholder="ashu@gmail.com (optional)"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                    />
                    <Button
                      variant="secondary"
                      className="w-full"
                      disabled={busy}
                      onClick={() => void handleCreateInvite()}
                    >
                      <UserPlus className="h-4 w-4" />
                      Create invite code
                    </Button>
                  </div>

                  <div className="rounded-2xl bg-surface-subtle/60 border border-line p-3.5 space-y-2.5">
                    <p className="text-xs font-semibold text-ink">Have an invite code?</p>
                    <Input
                      aria-label="Member invite code"
                      placeholder="e.g. KHT-94AB"
                      value={acceptCode}
                      onChange={(e) => setAcceptCode(e.target.value.toUpperCase())}
                      className="font-mono uppercase"
                    />
                    <Button
                      className="w-full"
                      disabled={busy || !acceptCode.trim()}
                      onClick={() => void handleAcceptInvite({ inviteCode: acceptCode })}
                    >
                      <Check className="h-4 w-4" />
                      Accept &amp; connect
                    </Button>
                  </div>
                </div>
              </div>
          </div>

          <div className="pt-3 border-t border-line">
            {!confirmDelete ? (
              <Button variant="danger" onClick={() => setConfirmDelete(true)}>
                <Trash2 className="h-4 w-4" />
                Delete cloud account
              </Button>
            ) : (
              <div className="rounded-2xl bg-danger-soft p-3.5 space-y-2.5">
                <p className="text-xs font-semibold text-danger">
                  Permanently delete your account and all synced data from the server? (Local data on this device stays untouched.)
                </p>
                <div className="flex gap-2">
                  <Button variant="danger" disabled={busy} onClick={() => void handleDeleteAccount()}>
                    Confirm delete account
                  </Button>
                  <Button variant="secondary" onClick={() => setConfirmDelete(false)}>
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
