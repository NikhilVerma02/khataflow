import {
  Archive,
  ArchiveRestore,
  ArrowLeftRight,
  Check,
  Copy,
  Link2,
  Mail,
  Pencil,
  Plus,
  QrCode,
  RefreshCw,
  Send,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useToast } from '../../components/Toast';
import { Button, Card, EmptyState, Field, Input, PageHeader } from '../../components/ui';
import {
  createPerson,
  formatUserError,
  listPeople,
  listTransactions,
  setPersonArchived,
  softDeletePerson,
  updatePerson,
  useLiveQuery,
} from '../../data';
import {
  computeBalancesByPerson,
  DEFAULT_PERSON_ID,
  formatPaise,
  type Person,
} from '../../domain';
import { useAuth } from '../auth/AuthContext';
import { SettleUpModal } from '../home/SettleUpModal';
import { buildBalanceReminderText } from '../reminders/remindersStore';
import { shareOrCopyText } from '../summary/shareSummary';
import {
  acceptHouseholdInvite,
  createHouseholdInvite,
  disconnectHousehold,
  fetchHouseholdStatus,
  loadSyncConfig,
  runIncrementalSync,
  saveSyncConfig,
  syncConnectedPeopleLocally,
  type HouseholdStatus,
} from '../sync/syncClient';

const AVATAR_TONES = [
  'bg-teal-500/15 text-teal-600 dark:text-teal-300',
  'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300',
  'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  'bg-rose-500/15 text-rose-600 dark:text-rose-300',
  'bg-sky-500/15 text-sky-600 dark:text-sky-300',
] as const;

export function PeoplePage() {
  const { showToast } = useToast();
  const { status: authStatus, user, serverUrl } = useAuth();
  const isSignedIn = authStatus === 'authenticated' && Boolean(user);

  const [showAddPanel, setShowAddPanel] = useState(false);
  const [addTab, setAddTab] = useState<'connect' | 'local'>('connect');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [upiId, setUpiId] = useState('');
  const [note, setNote] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [acceptCode, setAcceptCode] = useState('');
  const [error, setError] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [household, setHousehold] = useState<HouseholdStatus | null>(null);
  const [settleTarget, setSettleTarget] = useState<{
    id: string;
    name: string;
    balancePaise: number;
    upiId?: string;
    upiQrDataUrl?: string;
  } | null>(null);

  const query = useLiveQuery(async () => {
    const [people, transactions] = await Promise.all([
      listPeople({ includeArchived: true }),
      listTransactions(),
    ]);
    return { people, transactions };
  }, []);

  const refreshHousehold = useCallback(async () => {
    if (!isSignedIn) return;
    try {
      const hh = await fetchHouseholdStatus(serverUrl);
      setHousehold(hh);
      await syncConnectedPeopleLocally(hh.connections);
    } catch {
      // silent when offline
    }
  }, [isSignedIn, serverUrl]);

  useEffect(() => {
    if (isSignedIn) {
      void refreshHousehold();
    }
  }, [isSignedIn, refreshHousehold]);

  const people = query.data?.people ?? [];
  const balances = useMemo(
    () => computeBalancesByPerson(query.data?.transactions ?? [], people),
    [query.data?.transactions, people],
  );
  const balanceMap = useMemo(
    () => new Map(balances.map((b) => [b.personId, b])),
    [balances],
  );
  const netBalance = useMemo(
    () => balances.reduce((sum, b) => sum + b.balancePaise, 0),
    [balances],
  );

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setEmail('');
    setUpiId('');
    setNote('');
    setError('');
    setShowAddPanel(false);
  };

  const openEdit = (p: Person) => {
    setEditingId(p.id);
    setName(p.name);
    setEmail(p.email ?? '');
    setUpiId(p.upiId ?? '');
    setNote(p.note);
    setAddTab('local');
    setError('');
    setShowAddPanel(true);
  };

  const handleSyncNow = async () => {
    if (!user) return;
    setSyncing(true);
    setError('');
    try {
      const cfg = loadSyncConfig();
      const res = await runIncrementalSync(serverUrl, cfg.lastSyncedAt, user.csrfToken, user);
      await refreshHousehold();
      showToast({
        message: `Synced (Shared: ↑${res.sharedPushed} ↓${res.sharedPulled})`,
        tone: 'success',
      });
    } catch (err) {
      setError(formatUserError(err, 'Could not sync right now.'));
    } finally {
      setSyncing(false);
    }
  };

  const handleSaveLocal = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const payload = {
        name: name.trim(),
        email: email.trim(),
        upiId: upiId.trim(),
        note: note.trim(),
      };
      if (editingId) {
        await updatePerson(editingId, payload);
        showToast({ message: 'Member updated', tone: 'success' });
      } else {
        await createPerson(payload);
        showToast({ message: `Added ${payload.name}`, tone: 'success' });
      }
      resetForm();
    } catch (err) {
      setError(formatUserError(err, 'Please enter a valid name.'));
    }
  };

  const handleCreateInvite = async () => {
    if (!user) return;
    setError('');
    setSyncing(true);
    try {
      const inv = await createHouseholdInvite(serverUrl, inviteEmail, user.csrfToken);
      setInviteEmail('');
      await refreshHousehold();
      showToast({ message: `Invite code created: ${inv.inviteCode}`, tone: 'success' });
    } catch (err) {
      setError(formatUserError(err, 'Could not create invite.'));
    } finally {
      setSyncing(false);
    }
  };

  const handleAcceptInvite = async (payload: { inviteCode?: string; connectionId?: string }) => {
    if (!user) return;
    setError('');
    setSyncing(true);
    try {
      const conn = await acceptHouseholdInvite(serverUrl, payload, user.csrfToken);
      setAcceptCode('');
      const cfg = loadSyncConfig();
      saveSyncConfig({ serverUrl, lastSyncedAt: cfg.lastSyncedAt, lastSharedSyncedAt: null });
      await runIncrementalSync(serverUrl, cfg.lastSyncedAt, user.csrfToken, user);
      await refreshHousehold();
      showToast({
        message: `Connected with ${conn.partnerUsername ?? conn.partnerEmail ?? 'member'}! Splits now sync both ways.`,
        tone: 'success',
      });
    } catch (err) {
      setError(formatUserError(err, 'Could not accept invite.'));
    } finally {
      setSyncing(false);
    }
  };

  const handleDisconnectMember = async (person: Person) => {
    if (!user || !person.connectionId) return;
    try {
      await disconnectHousehold(serverUrl, user.csrfToken, person.connectionId);
      await refreshHousehold();
      showToast({ message: `Disconnected from ${person.name}`, tone: 'success' });
    } catch (err) {
      showToast({ message: formatUserError(err, 'Could not disconnect.'), tone: 'danger' });
    }
  };

  const handleCancelInvite = async (connectionId: string) => {
    if (!user) return;
    try {
      await disconnectHousehold(serverUrl, user.csrfToken, connectionId);
      await refreshHousehold();
      showToast({ message: 'Invite cancelled' });
    } catch (err) {
      showToast({ message: formatUserError(err, 'Could not cancel invite.'), tone: 'danger' });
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

  const handleDelete = async (p: Person) => {
    await softDeletePerson(p.id);
    showToast({ message: `Removed ${p.name}` });
  };

  const activeCount = people.filter((p) => !p.archived).length;
  const connectedCount = people.filter((p) => !p.archived && Boolean(p.connectionId)).length;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Split Partners"
        title="People"
        subtitle="Connected members sync splits automatically both ways — private expenses always stay hidden."
        action={
          <div className="flex items-center gap-2">
            {isSignedIn && (
              <Button variant="secondary" disabled={syncing} onClick={() => void handleSyncNow()}>
                <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">Sync</span>
              </Button>
            )}
            <Button
              onClick={() => {
                if (showAddPanel && !editingId) {
                  resetForm();
                } else {
                  setEditingId(null);
                  setAddTab(isSignedIn ? 'connect' : 'local');
                  setError('');
                  setShowAddPanel(true);
                }
              }}
            >
              <UserPlus className="h-4 w-4" />
              Add member
            </Button>
          </div>
        }
      />

      {/* Summary strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <Card className="p-4 sm:p-5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-soft">
            Members
          </p>
          <p className="text-2xl font-bold tabular mt-1">{activeCount}</p>
        </Card>
        <Card className="p-4 sm:p-5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-soft">
            Connected (2-way)
          </p>
          <p className="text-2xl font-bold tabular text-accent-ink mt-1">{connectedCount}</p>
        </Card>
        <Card className="p-4 sm:p-5 col-span-2 sm:col-span-1">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-soft">
            Overall split balance
          </p>
          <p
            className={`text-2xl font-bold tabular mt-1 ${
              netBalance > 0 ? 'text-accent-ink' : netBalance < 0 ? 'text-warn' : 'text-ink'
            }`}
          >
            {netBalance === 0
              ? 'Settled'
              : netBalance > 0
                ? `+${formatPaise(netBalance)}`
                : formatPaise(netBalance)}
          </p>
        </Card>
      </div>

      {/* Pending incoming invites */}
      {(household?.pendingIncoming ?? []).map((inc) => (
        <div
          key={inc.id}
          className="rounded-2xl border border-accent/40 bg-accent-soft/50 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="text-sm">
            <p className="font-semibold text-ink">
              Invite from{' '}
              <span className="text-accent-ink">
                {inc.partnerUsername ?? inc.partnerEmail ?? 'a member'}
              </span>
            </p>
            <p className="text-xs text-ink-muted">
              Accept to automatically share split expenses both ways.
            </p>
          </div>
          <Button
            disabled={syncing}
            onClick={() => void handleAcceptInvite({ connectionId: inc.id })}
          >
            <Check className="h-4 w-4" />
            Accept &amp; connect
          </Button>
        </div>
      ))}

      {/* Pending outgoing invite codes */}
      {(household?.pendingOutgoing ?? []).map((out) => (
        <div
          key={out.id}
          className="rounded-2xl border border-line bg-surface px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="text-sm">
            <p className="font-semibold text-ink">
              Pending invite code:{' '}
              <span className="font-mono text-accent-ink tracking-wider">{out.inviteCode}</span>
            </p>
            <p className="text-xs text-ink-muted">
              {out.inviteEmail
                ? `Sent for ${out.inviteEmail} — share the code so they can accept on their phone.`
                : 'Share this code with your flatmate or friend to connect.'}
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" className="min-h-[38px] text-xs px-3" onClick={() => void copyCode(out.inviteCode)}>
              <Copy className="h-3.5 w-3.5" />
              Copy
            </Button>
            <Button variant="ghost" className="min-h-[38px] text-xs px-2.5" onClick={() => void handleCancelInvite(out.id)}>
              Cancel
            </Button>
          </div>
        </div>
      ))}

      {/* Add / Connect member panel */}
      {showAddPanel && (
        <Card className="border-accent/40 space-y-4">
          {!editingId && isSignedIn && (
            <div className="grid grid-cols-2 gap-1 rounded-2xl bg-surface-subtle p-1 border border-line max-w-sm">
              <button
                type="button"
                onClick={() => {
                  setAddTab('connect');
                  setError('');
                }}
                className={`min-h-[40px] rounded-xl text-xs sm:text-sm font-semibold cursor-pointer ${
                  addTab === 'connect' ? 'bg-surface text-ink shadow-xs' : 'text-ink-muted'
                }`}
              >
                Connect account
              </button>
              <button
                type="button"
                onClick={() => {
                  setAddTab('local');
                  setError('');
                }}
                className={`min-h-[40px] rounded-xl text-xs sm:text-sm font-semibold cursor-pointer ${
                  addTab === 'local' ? 'bg-surface text-ink shadow-xs' : 'text-ink-muted'
                }`}
              >
                Local person only
              </button>
            </div>
          )}

          {addTab === 'connect' && isSignedIn && !editingId ? (
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="rounded-2xl bg-surface-subtle/60 border border-line p-4 space-y-3">
                <div>
                  <p className="text-sm font-semibold">Invite a member</p>
                  <p className="text-xs text-ink-muted mt-0.5">
                    Generate a code they accept on their own phone.
                  </p>
                </div>
                <Input
                  aria-label="Member email (optional)"
                  type="email"
                  placeholder="ashu@gmail.com (optional)"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                />
                <Button className="w-full" disabled={syncing} onClick={() => void handleCreateInvite()}>
                  <UserPlus className="h-4 w-4" />
                  Generate invite code
                </Button>
              </div>

              <div className="rounded-2xl bg-surface-subtle/60 border border-line p-4 space-y-3">
                <div>
                  <p className="text-sm font-semibold">Have an invite code?</p>
                  <p className="text-xs text-ink-muted mt-0.5">
                    Enter their code to connect both accounts immediately.
                  </p>
                </div>
                <Input
                  aria-label="Invite code"
                  placeholder="e.g. KHT-94AB"
                  value={acceptCode}
                  onChange={(e) => setAcceptCode(e.target.value.toUpperCase())}
                  className="font-mono uppercase"
                />
                <Button
                  className="w-full"
                  disabled={syncing || !acceptCode.trim()}
                  onClick={() => void handleAcceptInvite({ inviteCode: acceptCode })}
                >
                  <Link2 className="h-4 w-4" />
                  Accept &amp; connect
                </Button>
              </div>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSaveLocal(e)} className="space-y-4">
              <h2 className="text-base font-semibold">
                {editingId ? 'Edit member' : 'Add local split person'}
              </h2>
              <div className="grid sm:grid-cols-2 gap-3">
                <Field label="Name" htmlFor="person-name">
                  <Input
                    id="person-name"
                    autoFocus
                    placeholder="e.g. Ashu, Rohan, Priya"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (error) setError('');
                    }}
                  />
                </Field>
                <Field label="Email (optional)" htmlFor="person-email">
                  <Input
                    id="person-email"
                    type="email"
                    placeholder="ashu@gmail.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </Field>
                <Field label="UPI ID (optional, for local member)" htmlFor="person-upi">
                  <Input
                    id="person-upi"
                    placeholder="e.g. ashu@ybl"
                    value={upiId}
                    onChange={(e) => setUpiId(e.target.value)}
                  />
                </Field>
                <Field label="Note (optional)" htmlFor="person-note">
                  <Input
                    id="person-note"
                    placeholder="e.g. Flatmate, Trip buddy"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </Field>
              </div>
              <div className="flex gap-2">
                <Button type="submit">{editingId ? 'Save changes' : 'Add person'}</Button>
                <Button variant="secondary" onClick={resetForm}>
                  Cancel
                </Button>
              </div>
            </form>
          )}

          {error && (
            <p role="alert" className="text-xs font-medium text-danger">
              {error}
            </p>
          )}
        </Card>
      )}

      {/* Unified list of ALL connected + local members */}
      {people.length === 0 ? (
        <EmptyState
          icon={<Users className="h-6 w-6" />}
          title="No members yet"
          description="Connect your flatmate via invite code or add a local person to split expenses."
          action={
            <Button onClick={() => setShowAddPanel(true)}>
              <Plus className="h-4 w-4" />
              Add member
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {people.map((person, idx) => {
            const bal = balanceMap.get(person.id);
            const balancePaise = bal?.balancePaise ?? 0;
            const txCount = bal?.transactionCount ?? 0;
            const initial = (person.name.trim()[0] ?? '?').toUpperCase();
            const isConnected = Boolean(person.connectionId);

            return (
              <Card
                key={person.id}
                className={`p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 card-interactive ${
                  person.archived ? 'opacity-60' : ''
                }`}
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div
                    className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-base font-bold ${
                      AVATAR_TONES[idx % AVATAR_TONES.length]
                    }`}
                  >
                    {initial}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-base font-semibold truncate">{person.name}</p>
                      {isConnected ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft border border-accent/25 px-2.5 py-0.5 text-[10px] font-bold text-accent-ink">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse-soft" />
                          Connected
                        </span>
                      ) : (
                        <span className="rounded-full bg-surface-subtle px-2 py-0.5 text-[10px] font-semibold text-ink-soft">
                          Local
                        </span>
                      )}
                      {(person.upiId || person.upiQrDataUrl) && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-surface-subtle border border-line px-2 py-0.5 text-[10px] font-semibold text-ink-muted">
                          <QrCode className="h-3 w-3 text-accent-ink" />
                          UPI ready
                        </span>
                      )}
                      {person.archived && (
                        <span className="rounded-full bg-surface-subtle px-2 py-0.5 text-[10px] font-semibold text-ink-soft">
                          Archived
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-ink-muted truncate mt-0.5">
                      {person.email && (
                        <span className="inline-flex items-center gap-1 mr-2">
                          <Mail className="h-3 w-3" />
                          {person.email}
                        </span>
                      )}
                      {!isConnected && (person.note || `${txCount} split ${txCount === 1 ? 'entry' : 'entries'}`)}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 shrink-0">
                  <div className="text-left sm:text-right">
                    <p
                      className={`text-base font-bold tabular ${
                        balancePaise > 0
                          ? 'text-accent-ink'
                          : balancePaise < 0
                            ? 'text-warn'
                            : 'text-ink-muted'
                      }`}
                    >
                      {balancePaise === 0
                        ? 'Settled'
                        : balancePaise > 0
                          ? `Owes ${formatPaise(balancePaise)}`
                          : `You owe ${formatPaise(Math.abs(balancePaise))}`}
                    </p>
                    <p className="text-[11px] text-ink-soft">
                      {txCount} shared {txCount === 1 ? 'item' : 'items'}
                    </p>
                  </div>

                  <div className="flex items-center gap-1">
                    {!person.archived && balancePaise > 0 && (
                      <Button
                        variant="secondary"
                        className="min-h-[38px] text-xs px-3"
                        title={`Send reminder to ${person.name}`}
                        onClick={() => {
                          const text = buildBalanceReminderText(person.name, balancePaise);
                          void shareOrCopyText(`Reminder for ${person.name}`, text).then(
                            (res) =>
                              showToast({
                                message:
                                  res === 'shared'
                                    ? `Reminder sent to ${person.name}!`
                                    : `Reminder for ${person.name} copied!`,
                                tone: 'success',
                              }),
                          );
                        }}
                      >
                        <Send className="h-3.5 w-3.5" />
                        Remind
                      </Button>
                    )}
                    {!person.archived && (
                      <Button
                        variant={balancePaise < 0 && (person.upiId || person.upiQrDataUrl) ? 'primary' : 'secondary'}
                        className="min-h-[38px] text-xs px-3"
                        onClick={() =>
                          setSettleTarget({
                            id: person.id,
                            name: person.name,
                            balancePaise,
                            upiId: person.upiId,
                            upiQrDataUrl: person.upiQrDataUrl,
                          })
                        }
                      >
                        <ArrowLeftRight className="h-3.5 w-3.5" />
                        {balancePaise < 0 && (person.upiId || person.upiQrDataUrl) ? 'Pay / Settle' : 'Settle'}
                      </Button>
                    )}
                    <button
                      type="button"
                      aria-label={`Edit ${person.name}`}
                      onClick={() => openEdit(person)}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-ink-muted hover:bg-surface-subtle hover:text-ink cursor-pointer"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    {isConnected && (
                      <button
                        type="button"
                        title="Disconnect member"
                        aria-label={`Disconnect ${person.name}`}
                        onClick={() => void handleDisconnectMember(person)}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-ink-muted hover:bg-danger-soft hover:text-danger cursor-pointer"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`${person.archived ? 'Restore' : 'Archive'} ${person.name}`}
                      onClick={() => void setPersonArchived(person.id, !person.archived)}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-ink-muted hover:bg-surface-subtle hover:text-ink cursor-pointer"
                    >
                      {person.archived ? (
                        <ArchiveRestore className="h-4 w-4" />
                      ) : (
                        <Archive className="h-4 w-4" />
                      )}
                    </button>
                    {person.id !== DEFAULT_PERSON_ID && !isConnected && (
                      <button
                        type="button"
                        aria-label={`Delete ${person.name}`}
                        onClick={() => void handleDelete(person)}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-ink-soft hover:bg-danger-soft hover:text-danger cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <SettleUpModal
        open={Boolean(settleTarget)}
        onClose={() => setSettleTarget(null)}
        flatmateName={settleTarget?.name ?? 'Flatmate'}
        runningBalancePaise={settleTarget?.balancePaise ?? 0}
        splitWithId={settleTarget?.id}
        upiId={settleTarget?.upiId}
        upiQrDataUrl={settleTarget?.upiQrDataUrl}
      />
    </div>
  );
}
