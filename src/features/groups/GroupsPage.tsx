import {
  ArrowRight,
  Check,
  MessageSquare,
  Plus,
  Receipt,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { useToast } from '../../components/Toast';
import { Button, Card, EmptyState, Field, Input, PageHeader, Select } from '../../components/ui';
import {
  addSplitActivity,
  createGroup,
  createGroupEntry,
  formatUserError,
  getReceiptForTarget,
  listGroupEntries,
  listGroups,
  listPeople,
  listSplitActivity,
  saveReceiptForTarget,
  setGroupEntryConfirmation,
  softDeleteGroup,
  softDeleteGroupEntry,
  useLiveQuery,
} from '../../data';
import {
  computeGroupAllocations,
  computeGroupNetBalances,
  formatPaise,
  getTodayLocalDate,
  parseRupeesToPaise,
  simplifyGroupDebts,
  type GroupEntry,
  type GroupMember,
  type GroupSplitMode,
  type SplitActivityItem,
} from '../../domain';
import { compressQrImageToDataUrl } from '../upi/qrTools';

export function GroupsPage() {
  const { showToast } = useToast();
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [memberInput, setMemberInput] = useState('You, Ashu, Karan');
  const [simplify, setSimplify] = useState(true);

  // Entry form
  const [title, setTitle] = useState('');
  const [amountText, setAmountText] = useState('');
  const [paidBy, setPaidBy] = useState('');
  const [splitMode, setSplitMode] = useState<GroupSplitMode>('equal');
  const [weights, setWeights] = useState<Record<string, string>>({});
  const [entryError, setEntryError] = useState('');

  // Activity / receipt drawer
  const [activeEntry, setActiveEntry] = useState<GroupEntry | null>(null);
  const [activity, setActivity] = useState<SplitActivityItem[]>([]);
  const [receiptUrl, setReceiptUrl] = useState<string | null>(null);
  const [commentText, setCommentText] = useState('');

  const data = useLiveQuery(async () => {
    const [groups, entries, people] = await Promise.all([
      listGroups(),
      listGroupEntries(),
      listPeople(),
    ]);
    return { groups, entries, people };
  }, []);

  const groups = useMemo(() => data.data?.groups ?? [], [data.data?.groups]);
  const allEntries = useMemo(() => data.data?.entries ?? [], [data.data?.entries]);
  const activeGroup = groups.find((g) => g.id === selectedGroupId) ?? groups[0] ?? null;
  const groupEntries = useMemo(
    () => (activeGroup ? allEntries.filter((e) => e.groupId === activeGroup.id) : []),
    [activeGroup, allEntries],
  );
  const balances = useMemo(
    () => (activeGroup ? computeGroupNetBalances(activeGroup.members, groupEntries) : []),
    [activeGroup, groupEntries],
  );
  const transfers = useMemo(() => simplifyGroupDebts(balances), [balances]);

  const handleCreateGroup = async (e: FormEvent) => {
    e.preventDefault();
    const names = memberInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const members: GroupMember[] = names.map((name, i) => ({
      id: `gm-${Date.now()}-${i}`,
      name,
    }));
    try {
      const g = await createGroup({ name: groupName, members });
      setGroupName('');
      setShowCreate(false);
      setSelectedGroupId(g.id);
      showToast({ message: `Created group "${g.name}"`, tone: 'success' });
    } catch (err) {
      showToast({ message: formatUserError(err), tone: 'danger' });
    }
  };

  const handleAddEntry = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeGroup) return;
    setEntryError('');
    try {
      const amountPaise = parseRupeesToPaise(amountText);
      const payerId = paidBy || activeGroup.members[0]!.id;
      const weightInputs = activeGroup.members.map((m) => {
        const raw = Number(weights[m.id] ?? (splitMode === 'away_days' ? '30' : '1'));
        const val = splitMode === 'exact' ? Math.round((Number(weights[m.id] ?? '0') || 0) * 100) : raw;
        return { memberId: m.id, value: val };
      });
      const allocations = computeGroupAllocations(amountPaise, splitMode, weightInputs);
      await createGroupEntry({
        groupId: activeGroup.id,
        type: 'expense',
        date: getTodayLocalDate(),
        title: title.trim() || 'Group expense',
        amountPaise,
        paidByMemberId: payerId,
        splitMode,
        allocations,
      });
      setTitle('');
      setAmountText('');
      setWeights({});
      showToast({ message: 'Group split added!', tone: 'success' });
    } catch (err) {
      setEntryError(formatUserError(err, 'Check split values and try again.'));
    }
  };

  const handleBillPack = async () => {
    if (!activeGroup) return;
    const today = getTodayLocalDate();
    const payerId = activeGroup.members[0]!.id;
    const templates = [
      { title: 'Flat Rent', amountPaise: 1500000 },
      { title: 'Wi-Fi / Broadband', amountPaise: 80000 },
      { title: 'Electricity Bill', amountPaise: 180000 },
    ];
    for (const tpl of templates) {
      const allocations = computeGroupAllocations(
        tpl.amountPaise,
        'equal',
        activeGroup.members.map((m) => ({ memberId: m.id, value: 1 })),
      );
      await createGroupEntry({
        groupId: activeGroup.id,
        type: 'expense',
        date: today,
        title: tpl.title,
        amountPaise: tpl.amountPaise,
        paidByMemberId: payerId,
        splitMode: 'equal',
        allocations,
        note: 'Generated from monthly flat bill pack (edit amounts as needed)',
      });
    }
    showToast({ message: 'Monthly flat bill pack added! Edit totals as needed.', tone: 'success' });
  };

  const openEntryDrawer = async (entry: GroupEntry) => {
    setActiveEntry(entry);
    const [acts, rec] = await Promise.all([
      listSplitActivity(entry.id),
      getReceiptForTarget(entry.id),
    ]);
    setActivity(acts);
    setReceiptUrl(rec?.dataUrl ?? null);
  };

  const handleAddComment = async () => {
    if (!activeEntry || !commentText.trim()) return;
    await addSplitActivity({
      targetId: activeEntry.id,
      authorName: 'You',
      kind: 'comment',
      message: commentText.trim(),
    });
    setCommentText('');
    setActivity(await listSplitActivity(activeEntry.id));
  };

  const handleReceiptUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeEntry) return;
    try {
      const dataUrl = await compressQrImageToDataUrl(file);
      await saveReceiptForTarget(activeEntry.id, dataUrl, 'image/webp');
      setReceiptUrl(dataUrl);
      showToast({ message: 'Compressed receipt photo saved!', tone: 'success' });
    } catch (err) {
      showToast({ message: formatUserError(err), tone: 'danger' });
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Phase 11 · N-Way Splits"
        title="Groups"
        subtitle="Split flat bills or trips across 3+ members with exact remainders, away-days math, simplified debts, and receipt proof."
        action={
          <Button onClick={() => setShowCreate((v) => !v)}>
            <Plus className="h-4 w-4" />
            New group
          </Button>
        }
      />

      {showCreate && (
        <Card className="border-accent/40">
          <form onSubmit={(e) => void handleCreateGroup(e)} className="space-y-3">
            <div className="grid sm:grid-cols-2 gap-3">
              <Field label="Group name" htmlFor="group-name">
                <Input
                  id="group-name"
                  required
                  placeholder="e.g. Flat 302 or Goa Trip"
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                />
              </Field>
              <Field label="Members (comma separated)" htmlFor="group-members">
                <Input
                  id="group-members"
                  required
                  placeholder="You, Ashu, Karan"
                  value={memberInput}
                  onChange={(e) => setMemberInput(e.target.value)}
                />
              </Field>
            </div>
            <div className="flex gap-2">
              <Button type="submit">Create group</Button>
              <Button variant="secondary" onClick={() => setShowCreate(false)}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}

      {groups.length === 0 ? (
        <EmptyState
          icon={<Users className="h-6 w-6" />}
          title="No groups yet"
          description="Create a group like Flat 302 or Goa Trip to split across 3+ people and simplify tangled debts."
          action={
            <Button onClick={() => setShowCreate(true)}>
              <Plus className="h-4 w-4" />
              Create first group
            </Button>
          }
        />
      ) : (
        <div className="space-y-5">
          {/* Group selector pills */}
          <div className="flex flex-wrap items-center gap-2">
            {groups.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => setSelectedGroupId(g.id)}
                className={`rounded-2xl px-4 min-h-[40px] text-sm font-semibold border cursor-pointer transition-all ${
                  activeGroup?.id === g.id
                    ? 'bg-accent text-accent-contrast border-accent'
                    : 'bg-surface border-line text-ink-muted hover:text-ink'
                }`}
              >
                {g.name} ({g.members.length})
              </button>
            ))}
          </div>

          {activeGroup && (
            <>
              {/* Balances & Simplified debts */}
              <Card className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold">{activeGroup.name} Balances</h2>
                    <p className="text-xs text-ink-muted">
                      {simplify ? 'Minimum transfers needed to settle everyone' : 'Net balance per member'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSimplify((v) => !v)}
                      className="rounded-xl border border-line bg-surface-subtle px-3 min-h-[36px] text-xs font-semibold text-ink cursor-pointer"
                    >
                      {simplify ? 'Show net balances' : 'Simplify debts'}
                    </button>
                    <Button variant="secondary" className="min-h-[36px] text-xs px-3" onClick={() => void handleBillPack()}>
                      Flat Bill Pack
                    </Button>
                    <button
                      type="button"
                      aria-label="Delete group"
                      onClick={() => void softDeleteGroup(activeGroup.id)}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-ink-soft hover:bg-danger-soft hover:text-danger cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {simplify ? (
                  transfers.length === 0 ? (
                    <p className="text-sm font-medium text-accent-ink">Everyone is all settled up! 🎉</p>
                  ) : (
                    <div className="space-y-2">
                      {transfers.map((tr) => (
                        <div
                          key={`${tr.fromMemberId}-${tr.toMemberId}`}
                          className="rounded-xl bg-surface-subtle/70 border border-line px-3.5 py-2.5 flex items-center justify-between text-sm"
                        >
                          <span className="inline-flex items-center gap-2">
                            <strong>{tr.fromName}</strong>
                            <ArrowRight className="h-3.5 w-3.5 text-ink-soft" />
                            <strong>{tr.toName}</strong>
                          </span>
                          <span className="font-bold tabular text-accent-ink">{formatPaise(tr.amountPaise)}</span>
                        </div>
                      ))}
                    </div>
                  )
                ) : (
                  <div className="grid sm:grid-cols-3 gap-2">
                    {balances.map((b) => (
                      <div key={b.memberId} className="rounded-xl bg-surface-subtle/70 border border-line px-3.5 py-2.5">
                        <p className="text-xs font-semibold text-ink-muted">{b.name}</p>
                        <p
                          className={`text-base font-bold tabular mt-0.5 ${
                            b.netPaise > 0 ? 'text-accent-ink' : b.netPaise < 0 ? 'text-warn' : 'text-ink'
                          }`}
                        >
                          {b.netPaise === 0
                            ? 'Settled'
                            : b.netPaise > 0
                              ? `Gets ${formatPaise(b.netPaise)}`
                              : `Owes ${formatPaise(Math.abs(b.netPaise))}`}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              {/* Add N-way expense */}
              <Card className="space-y-4">
                <h2 className="text-base font-semibold">Add group expense</h2>
                <form onSubmit={(e) => void handleAddEntry(e)} className="space-y-3">
                  <div className="grid sm:grid-cols-4 gap-3">
                    <Field label="Title" htmlFor="ge-title" className="sm:col-span-2">
                      <Input
                        id="ge-title"
                        required
                        placeholder="e.g. Goa dinner or Electricity"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                      />
                    </Field>
                    <Field label="Amount (₹)" htmlFor="ge-amt">
                      <Input
                        id="ge-amt"
                        required
                        inputMode="decimal"
                        placeholder="1000"
                        value={amountText}
                        onChange={(e) => setAmountText(e.target.value)}
                        className="tabular"
                      />
                    </Field>
                    <Field label="Paid by" htmlFor="ge-payer">
                      <Select
                        id="ge-payer"
                        value={paidBy || activeGroup.members[0]!.id}
                        onChange={(e) => setPaidBy(e.target.value)}
                      >
                        {activeGroup.members.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ['equal', 'Equal'],
                        ['exact', 'Exact ₹'],
                        ['percent', 'Percent %'],
                        ['shares', 'Shares'],
                        ['away_days', 'Days present'],
                      ] as const
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setSplitMode(mode)}
                        className={`rounded-xl px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                          splitMode === mode
                            ? 'bg-accent text-accent-contrast'
                            : 'bg-surface-subtle text-ink-muted'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {splitMode !== 'equal' && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {activeGroup.members.map((m) => (
                        <Field
                          key={m.id}
                          label={
                            splitMode === 'exact'
                              ? `${m.name} (₹)`
                              : splitMode === 'percent'
                                ? `${m.name} (%)`
                                : splitMode === 'away_days'
                                  ? `${m.name} (days)`
                                  : `${m.name} (ratio)`
                          }
                          htmlFor={`w-${m.id}`}
                        >
                          <Input
                            id={`w-${m.id}`}
                            inputMode="decimal"
                            placeholder={splitMode === 'away_days' ? '30' : '1'}
                            value={weights[m.id] ?? ''}
                            onChange={(e) =>
                              setWeights((prev) => ({ ...prev, [m.id]: e.target.value }))
                            }
                            className="tabular"
                          />
                        </Field>
                      ))}
                    </div>
                  )}

                  {entryError && <p className="text-xs font-medium text-danger">{entryError}</p>}
                  <Button type="submit">Add split</Button>
                </form>
              </Card>

              {/* Group entries */}
              <div className="space-y-2.5">
                {groupEntries.map((entry) => {
                  const payer = activeGroup.members.find((m) => m.id === entry.paidByMemberId)?.name ?? 'Member';
                  const myStatus = entry.confirmations?.[activeGroup.members[0]!.id];
                  return (
                    <Card key={entry.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold">{entry.title}</p>
                        <p className="text-xs text-ink-muted mt-0.5">
                          {entry.date} · Paid by <strong>{payer}</strong> · {entry.splitMode.replace('_', ' ')}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold tabular">{formatPaise(entry.amountPaise)}</span>
                        <button
                          type="button"
                          onClick={() =>
                            void setGroupEntryConfirmation(
                              entry.id,
                              activeGroup.members[0]!.id,
                              myStatus === 'confirmed' ? 'disputed' : 'confirmed',
                              'You',
                            )
                          }
                          className={`rounded-lg px-2 py-1 text-[10px] font-bold cursor-pointer ${
                            myStatus === 'confirmed'
                              ? 'bg-accent-soft text-accent-ink'
                              : myStatus === 'disputed'
                                ? 'bg-danger-soft text-danger'
                                : 'bg-surface-subtle text-ink-muted'
                          }`}
                        >
                          {myStatus === 'confirmed' ? (
                            <span className="inline-flex items-center gap-1"><Check className="h-3 w-3" /> Confirmed</span>
                          ) : myStatus === 'disputed' ? (
                            'Disputed'
                          ) : (
                            'Confirm'
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => void openEntryDrawer(entry)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-subtle cursor-pointer"
                          aria-label="Comments and receipt"
                        >
                          <MessageSquare className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void softDeleteGroupEntry(entry.id)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-soft hover:bg-danger-soft hover:text-danger cursor-pointer"
                          aria-label="Delete group entry"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </Card>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* Activity & Compressed Receipt Proof Modal */}
      {activeEntry && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 p-0 sm:p-4"
          onClick={() => setActiveEntry(null)}
        >
          <div
            className="w-full max-w-md max-h-[88dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-line bg-surface p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold">{activeEntry.title}</h3>
                <p className="text-xs text-ink-muted">{formatPaise(activeEntry.amountPaise)} · {activeEntry.date}</p>
              </div>
              <button
                type="button"
                onClick={() => setActiveEntry(null)}
                className="h-9 w-9 inline-flex items-center justify-center rounded-xl text-ink-muted cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-bold uppercase text-ink-soft inline-flex items-center gap-1.5">
                <Receipt className="h-3.5 w-3.5" /> Receipt photo proof
              </p>
              {receiptUrl && (
                <img
                  src={receiptUrl}
                  alt="Attached receipt"
                  className="w-full max-h-48 object-contain rounded-xl border border-line bg-white p-1"
                />
              )}
              <label className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface-subtle px-3 py-2 text-xs font-semibold cursor-pointer">
                <Plus className="h-3.5 w-3.5" />
                {receiptUrl ? 'Replace receipt' : 'Attach receipt photo'}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => void handleReceiptUpload(e)}
                  className="hidden"
                />
              </label>
            </div>

            <div className="space-y-2 pt-2 border-t border-line">
              <p className="text-xs font-bold uppercase text-ink-soft">Activity &amp; comments</p>
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {activity.map((a) => (
                  <div key={a.id} className="rounded-xl bg-surface-subtle/70 px-3 py-2 text-xs">
                    <strong>{a.authorName}:</strong> {a.message}
                  </div>
                ))}
              </div>
              <div className="flex gap-2">
                <Input
                  placeholder="Add a comment…"
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                />
                <Button onClick={() => void handleAddComment()}>Post</Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
