import {
  type EmiPlan,
  type Group,
  type GroupAllocation,
  type GroupEntry,
  type GroupMember,
  type GroupSplitMode,
  type LocalDate,
  type Paise,
  type ReceiptAttachment,
  type SplitActivityItem,
  type WishlistCooldown,
} from '../domain';
import { db, ensureSeeded, type ExpenseTrackerDB } from './db';

function nowISO(): string {
  return new Date().toISOString();
}

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

// --- Groups (Phase 11) ---

export async function listGroups(database: ExpenseTrackerDB = db): Promise<Group[]> {
  await ensureSeeded(database);
  const rows = await database.groups.toArray();
  return rows.filter((g) => !g.deletedAt).sort((a, b) => a.name.localeCompare(b.name));
}

export async function createGroup(
  input: { name: string; description?: string; members: GroupMember[] },
  database: ExpenseTrackerDB = db,
): Promise<Group> {
  await ensureSeeded(database);
  const name = input.name.trim();
  if (!name) throw new Error('Enter a group name.');
  if (input.members.length < 2) throw new Error('Add at least 2 members to a group.');
  const ts = nowISO();
  const group: Group = {
    id: makeId(),
    name: name.slice(0, 60),
    description: (input.description ?? '').trim().slice(0, 160),
    members: input.members,
    archived: false,
    createdAt: ts,
    updatedAt: ts,
  };
  await database.groups.put(group);
  return group;
}

export async function softDeleteGroup(id: string, database: ExpenseTrackerDB = db): Promise<void> {
  const existing = await database.groups.get(id);
  if (!existing) return;
  const ts = nowISO();
  await database.groups.put({ ...existing, deletedAt: ts, updatedAt: ts });
}

export async function listGroupEntries(
  groupId?: string,
  database: ExpenseTrackerDB = db,
): Promise<GroupEntry[]> {
  await ensureSeeded(database);
  const rows = groupId
    ? await database.groupEntries.where('groupId').equals(groupId).toArray()
    : await database.groupEntries.toArray();
  return rows
    .filter((e) => !e.deletedAt)
    .sort((a, b) => (b.date !== a.date ? b.date.localeCompare(a.date) : b.createdAt.localeCompare(a.createdAt)));
}

export async function createGroupEntry(
  input: {
    groupId: string;
    type: 'expense' | 'settlement';
    date: LocalDate;
    title: string;
    amountPaise: Paise;
    paidByMemberId: string;
    splitMode: GroupSplitMode;
    allocations: GroupAllocation[];
    note?: string;
    authorName?: string;
  },
  database: ExpenseTrackerDB = db,
): Promise<GroupEntry> {
  await ensureSeeded(database);
  const ts = nowISO();
  const entry: GroupEntry = {
    id: makeId(),
    groupId: input.groupId,
    type: input.type,
    date: input.date,
    title: input.title.trim().slice(0, 100) || (input.type === 'settlement' ? 'Settlement' : 'Group expense'),
    amountPaise: input.amountPaise,
    paidByMemberId: input.paidByMemberId,
    splitMode: input.splitMode,
    allocations: input.allocations,
    confirmations: {},
    note: (input.note ?? '').trim().slice(0, 240),
    createdAt: ts,
    updatedAt: ts,
  };
  await database.groupEntries.put(entry);
  await addSplitActivity(
    {
      targetId: entry.id,
      authorName: input.authorName ?? 'You',
      kind: 'edit',
      message: `Added "${entry.title}" (${(entry.amountPaise / 100).toFixed(2)})`,
    },
    database,
  );
  return entry;
}

export async function setGroupEntryConfirmation(
  entryId: string,
  memberId: string,
  status: 'confirmed' | 'disputed',
  authorName: string,
  database: ExpenseTrackerDB = db,
): Promise<void> {
  const existing = await database.groupEntries.get(entryId);
  if (!existing || existing.deletedAt) return;
  const confirmations = { ...(existing.confirmations ?? {}), [memberId]: status };
  await database.groupEntries.put({ ...existing, confirmations, updatedAt: nowISO() });
  await addSplitActivity(
    {
      targetId: entryId,
      authorName,
      kind: 'status',
      message: status === 'confirmed' ? 'Confirmed this split' : 'Marked this split as disputed',
    },
    database,
  );
}

export async function softDeleteGroupEntry(id: string, database: ExpenseTrackerDB = db): Promise<void> {
  const existing = await database.groupEntries.get(id);
  if (!existing) return;
  const ts = nowISO();
  await database.groupEntries.put({ ...existing, deletedAt: ts, updatedAt: ts });
}

// --- Activity & Comments ---

export async function listSplitActivity(
  targetId: string,
  database: ExpenseTrackerDB = db,
): Promise<SplitActivityItem[]> {
  await ensureSeeded(database);
  const rows = await database.splitActivity.where('targetId').equals(targetId).toArray();
  return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function addSplitActivity(
  input: {
    targetId: string;
    authorName: string;
    kind: SplitActivityItem['kind'];
    message: string;
  },
  database: ExpenseTrackerDB = db,
): Promise<SplitActivityItem> {
  await ensureSeeded(database);
  const item: SplitActivityItem = {
    id: makeId(),
    targetId: input.targetId,
    authorName: input.authorName.trim() || 'You',
    kind: input.kind,
    message: input.message.trim().slice(0, 300),
    createdAt: nowISO(),
  };
  await database.splitActivity.put(item);
  return item;
}

// --- Compressed WebP Receipts ---

export async function getReceiptForTarget(
  targetId: string,
  database: ExpenseTrackerDB = db,
): Promise<ReceiptAttachment | undefined> {
  await ensureSeeded(database);
  return database.receiptAttachments.where('targetId').equals(targetId).first();
}

export async function saveReceiptForTarget(
  targetId: string,
  dataUrl: string,
  mimeType: string,
  database: ExpenseTrackerDB = db,
): Promise<ReceiptAttachment> {
  await ensureSeeded(database);
  if (!dataUrl.startsWith('data:image/')) {
    throw new Error('Only image receipts are supported.');
  }
  if (dataUrl.length > 220_000) {
    throw new Error('Compressed receipt exceeds 160 KB limit.');
  }
  const existing = await getReceiptForTarget(targetId, database);
  const rec: ReceiptAttachment = {
    id: existing?.id ?? makeId(),
    targetId,
    dataUrl,
    mimeType,
    createdAt: nowISO(),
  };
  await database.receiptAttachments.put(rec);
  return rec;
}

// --- EMI Plans (Phase 13) ---

export async function listEmiPlans(database: ExpenseTrackerDB = db): Promise<EmiPlan[]> {
  await ensureSeeded(database);
  const rows = await database.emiPlans.toArray();
  return rows.filter((r) => !r.deletedAt).sort((a, b) => a.name.localeCompare(b.name));
}

export async function createEmiPlan(
  input: Omit<EmiPlan, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'>,
  database: ExpenseTrackerDB = db,
): Promise<EmiPlan> {
  await ensureSeeded(database);
  const ts = nowISO();
  const plan: EmiPlan = { ...input, id: makeId(), createdAt: ts, updatedAt: ts };
  await database.emiPlans.put(plan);
  return plan;
}

export async function advanceEmiPaidMonth(id: string, database: ExpenseTrackerDB = db): Promise<void> {
  const existing = await database.emiPlans.get(id);
  if (!existing || existing.deletedAt) return;
  const nextPaid = Math.min(existing.tenureMonths, existing.paidMonths + 1);
  await database.emiPlans.put({
    ...existing,
    paidMonths: nextPaid,
    active: nextPaid < existing.tenureMonths,
    updatedAt: nowISO(),
  });
}

export async function softDeleteEmiPlan(id: string, database: ExpenseTrackerDB = db): Promise<void> {
  const existing = await database.emiPlans.get(id);
  if (!existing) return;
  const ts = nowISO();
  await database.emiPlans.put({ ...existing, deletedAt: ts, updatedAt: ts });
}

// --- Buy-or-Wait Cooldowns (Phase 13) ---

export async function listWishlistCooldowns(
  database: ExpenseTrackerDB = db,
): Promise<WishlistCooldown[]> {
  await ensureSeeded(database);
  const rows = await database.wishlistCooldowns.toArray();
  return rows
    .filter((w) => !w.deletedAt)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function createWishlistCooldown(
  input: { name: string; pricePaise: Paise; unlockAt: string; note?: string },
  database: ExpenseTrackerDB = db,
): Promise<WishlistCooldown> {
  await ensureSeeded(database);
  const ts = nowISO();
  const item: WishlistCooldown = {
    id: makeId(),
    name: input.name.trim().slice(0, 80),
    pricePaise: input.pricePaise,
    unlockAt: input.unlockAt,
    status: 'cooling',
    note: (input.note ?? '').trim().slice(0, 200),
    createdAt: ts,
    updatedAt: ts,
  };
  await database.wishlistCooldowns.put(item);
  return item;
}

export async function updateWishlistStatus(
  id: string,
  status: WishlistCooldown['status'],
  database: ExpenseTrackerDB = db,
): Promise<void> {
  const existing = await database.wishlistCooldowns.get(id);
  if (!existing) return;
  await database.wishlistCooldowns.put({ ...existing, status, updatedAt: nowISO() });
}
