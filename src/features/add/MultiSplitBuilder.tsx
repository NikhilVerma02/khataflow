import { Check, User, Users } from 'lucide-react';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  computeGroupAllocations,
  DEFAULT_PERSON_ID,
  formatPaise,
  type GroupSplitMode,
  type Person,
} from '../../domain';

export const ME_MEMBER_ID = '__me__';

export interface MultiSplitState {
  enabled: boolean; // false = "Only mine", true = "Split"
  mode: Exclude<GroupSplitMode, 'away_days'>;
  selectedIds: string[]; // may contain ME_MEMBER_ID and/or person.id values
  weights: Record<string, string>; // memberId -> raw input for exact/percent/shares
}

export interface ComputedMultiSplit {
  valid: boolean;
  error: string | null;
  allocations: Array<{ id: string; name: string; isMe: boolean; amountPaise: number }>;
  mySharePaise: number;
  friendsTotalPaise: number;
}

export function evaluateMultiSplit(
  amountPaise: number,
  state: MultiSplitState,
  people: readonly Person[],
): ComputedMultiSplit {
  if (!state.enabled) {
    return {
      valid: true,
      error: null,
      allocations: [{ id: ME_MEMBER_ID, name: 'Me', isMe: true, amountPaise }],
      mySharePaise: amountPaise,
      friendsTotalPaise: 0,
    };
  }

  if (amountPaise <= 0) {
    return {
      valid: false,
      error: 'Enter an amount above ₹0 to preview each person’s share.',
      allocations: [],
      mySharePaise: 0,
      friendsTotalPaise: 0,
    };
  }

  const activePeople = people.filter(
    (p) =>
      !p.deletedAt &&
      !p.archived &&
      !(p.id === DEFAULT_PERSON_ID && !p.connectionId && !p.linkedUserId),
  );
  const validIds = state.selectedIds.filter(
    (id) => id === ME_MEMBER_ID || activePeople.some((p) => p.id === id),
  );

  if (validIds.length === 0) {
    return {
      valid: false,
      error: 'Select at least one person to split with.',
      allocations: [],
      mySharePaise: 0,
      friendsTotalPaise: 0,
    };
  }

  try {
    const inputs = validIds.map((id) => {
      const raw = state.weights[id] ?? '';
      if (state.mode === 'equal') return { memberId: id, value: 1 };
      if (state.mode === 'exact') {
        const rupees = Number(raw || '0');
        if (!Number.isFinite(rupees) || rupees < 0) {
          throw new Error('Enter valid non-negative rupee amounts.');
        }
        return { memberId: id, value: Math.round(rupees * 100) };
      }
      if (state.mode === 'percent') {
        const pct = Number(raw || '0');
        if (!Number.isFinite(pct) || pct < 0) {
          throw new Error('Enter valid percentages (0–100).');
        }
        return { memberId: id, value: pct };
      }
      const share = Number(raw || '1');
      if (!Number.isFinite(share) || share < 0) {
        throw new Error('Enter valid share numbers (e.g. 1, 2, 1.5).');
      }
      return { memberId: id, value: share };
    });

    const rawAllocs = computeGroupAllocations(amountPaise, state.mode, inputs);
    const peopleById = new Map(activePeople.map((p) => [p.id, p]));
    const allocations = rawAllocs.map((a) => ({
      id: a.memberId,
      name: a.memberId === ME_MEMBER_ID ? 'Me' : peopleById.get(a.memberId)?.name ?? 'Member',
      isMe: a.memberId === ME_MEMBER_ID,
      amountPaise: a.amountPaise,
    }));

    const mySharePaise = allocations.find((a) => a.isMe)?.amountPaise ?? 0;
    const friendsTotalPaise = allocations
      .filter((a) => !a.isMe)
      .reduce((sum, a) => sum + a.amountPaise, 0);

    return {
      valid: true,
      error: null,
      allocations,
      mySharePaise,
      friendsTotalPaise,
    };
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? err.message : 'Check split values.',
      allocations: [],
      mySharePaise: 0,
      friendsTotalPaise: 0,
    };
  }
}

export function MultiSplitBuilder({
  amountPaise,
  people,
  state,
  onChange,
}: {
  amountPaise: number;
  people: readonly Person[];
  state: MultiSplitState;
  onChange: (next: MultiSplitState) => void;
}) {
  const activePeople = useMemo(
    () =>
      people.filter(
        (p) =>
          !p.deletedAt &&
          !p.archived &&
          !(p.id === DEFAULT_PERSON_ID && !p.connectionId && !p.linkedUserId),
      ),
    [people],
  );

  const preview = useMemo(
    () => evaluateMultiSplit(amountPaise, state, activePeople),
    [amountPaise, state, activePeople],
  );

  const allocMap = useMemo(
    () => new Map(preview.allocations.map((a) => [a.id, a.amountPaise])),
    [preview.allocations],
  );

  const toggleMember = (id: string) => {
    const exists = state.selectedIds.includes(id);
    const nextIds = exists
      ? state.selectedIds.filter((x) => x !== id)
      : [...state.selectedIds, id];
    onChange({ ...state, selectedIds: nextIds });
  };

  const selectAll = () => {
    onChange({
      ...state,
      selectedIds: [ME_MEMBER_ID, ...activePeople.map((p) => p.id)],
    });
  };

  const selectOnlyFriends = () => {
    onChange({
      ...state,
      selectedIds: activePeople.map((p) => p.id),
    });
  };

  const setWeight = (id: string, value: string) => {
    onChange({
      ...state,
      weights: { ...state.weights, [id]: value },
    });
  };

  // Helper live sum hint for exact & percent modes
  const sumHint = useMemo(() => {
    if (!state.enabled || state.selectedIds.length === 0) return null;
    if (state.mode === 'percent') {
      const total = state.selectedIds.reduce(
        (s, id) => s + (Number(state.weights[id] ?? '0') || 0),
        0,
      );
      const diff = Math.round((100 - total) * 100) / 100;
      if (Math.abs(diff) <= 0.01) return { ok: true, text: 'Total: 100% ✓' };
      return {
        ok: false,
        text: diff > 0 ? `${total}% used · ${diff}% left` : `${total}% used · ${Math.abs(diff)}% over`,
      };
    }
    if (state.mode === 'exact' && amountPaise > 0) {
      const total = state.selectedIds.reduce(
        (s, id) => s + Math.round((Number(state.weights[id] ?? '0') || 0) * 100),
        0,
      );
      const diff = amountPaise - total;
      if (diff === 0) return { ok: true, text: `Exact total: ${formatPaise(amountPaise)} ✓` };
      return {
        ok: false,
        text:
          diff > 0
            ? `${formatPaise(total)} assigned · ${formatPaise(diff)} left`
            : `${formatPaise(total)} assigned · ${formatPaise(Math.abs(diff))} over`,
      };
    }
    return null;
  }, [state, amountPaise]);

  return (
    <div className="sm:col-span-2 space-y-3">
      {/* Clean 2-option primary toggle: Only mine | Split */}
      <div className="space-y-1.5">
        <p className="text-xs font-semibold text-ink-muted">Split</p>
        <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-surface-subtle p-1 border border-line max-w-sm">
          <button
            type="button"
            onClick={() => onChange({ ...state, enabled: false })}
            className={`inline-flex items-center justify-center gap-2 min-h-[42px] rounded-xl text-sm font-semibold transition-all cursor-pointer ${
              !state.enabled
                ? 'bg-surface text-ink shadow-xs border border-line/60'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            <User className="h-4 w-4" />
            Only mine
          </button>
          <button
            type="button"
            onClick={() => {
              const initialIds =
                state.selectedIds.length > 0
                  ? state.selectedIds
                  : [ME_MEMBER_ID, ...activePeople.map((p) => p.id)];
              onChange({ ...state, enabled: true, selectedIds: initialIds });
            }}
            className={`inline-flex items-center justify-center gap-2 min-h-[42px] rounded-xl text-sm font-semibold transition-all cursor-pointer ${
              state.enabled
                ? 'bg-accent text-accent-contrast shadow-xs'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            <Users className="h-4 w-4" />
            Split
          </button>
        </div>
      </div>

      {/* Multi-member PhonePe / Splitwise-style builder */}
      {state.enabled && (
        <div className="rounded-2xl border border-accent/35 bg-accent-soft/25 p-4 space-y-3.5 animate-enter">
          {/* Split method tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['equal', 'Equal'],
                  ['exact', 'Exact ₹'],
                  ['percent', 'Percent %'],
                  ['shares', 'Shares'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onChange({ ...state, mode })}
                  className={`rounded-xl px-3 min-h-[34px] text-xs font-semibold transition-all cursor-pointer ${
                    state.mode === mode
                      ? 'bg-accent text-accent-contrast'
                      : 'bg-surface border border-line text-ink-muted hover:text-ink'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 text-[11px] font-semibold">
              <button
                type="button"
                onClick={selectAll}
                className="text-accent-ink hover:underline cursor-pointer"
              >
                All ({activePeople.length + 1})
              </button>
              <span className="text-line">·</span>
              <button
                type="button"
                onClick={selectOnlyFriends}
                className="text-ink-muted hover:text-ink cursor-pointer"
                title="Paid on behalf of friends only (uncheck Me)"
              >
                Friends only
              </button>
            </div>
          </div>

          {/* Member checkboxes (including Me!) */}
          <div className="space-y-2">
            {[
              { id: ME_MEMBER_ID, name: 'Me (you)', isMe: true, connected: false },
              ...activePeople.map((p) => ({
                id: p.id,
                name: p.name,
                isMe: false,
                connected: Boolean(p.connectionId),
              })),
            ].map((member) => {
              const checked = state.selectedIds.includes(member.id);
              const computedAmt = allocMap.get(member.id);
              return (
                <div
                  key={member.id}
                  className={`rounded-xl border px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 transition-all ${
                    checked
                      ? 'border-accent/40 bg-surface'
                      : 'border-line bg-surface/50 opacity-75'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleMember(member.id)}
                    className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                        checked
                          ? 'bg-accent border-accent text-accent-contrast'
                          : 'border-line-strong bg-surface-subtle'
                      }`}
                    >
                      {checked && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                    </span>
                    <span className="text-sm font-semibold text-ink truncate">{member.name}</span>
                    {member.connected && (
                      <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-bold text-accent-ink">
                        Connected
                      </span>
                    )}
                  </button>

                  <div className="flex items-center gap-2 shrink-0">
                    {checked && state.mode !== 'equal' && (
                      <div className="relative w-24">
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={`${member.name} ${state.mode}`}
                          placeholder={state.mode === 'shares' ? '1' : '0'}
                          value={state.weights[member.id] ?? (state.mode === 'shares' ? '1' : '')}
                          onChange={(e) => setWeight(member.id, e.target.value)}
                          className="w-full rounded-lg border border-line bg-surface-subtle px-2.5 py-1 text-right text-xs font-semibold tabular text-ink focus:outline-none focus:border-accent"
                        />
                        {state.mode === 'percent' && (
                          <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-ink-soft">
                            %
                          </span>
                        )}
                      </div>
                    )}
                    <span className="min-w-[68px] text-right text-xs font-bold tabular text-ink">
                      {checked && computedAmt !== undefined ? formatPaise(computedAmt) : '—'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {activePeople.length === 0 && (
            <p className="text-xs text-ink-muted">
              No friends added yet.{' '}
              <Link to="/people" className="font-semibold text-accent-ink hover:underline">
                Add or connect members on People →
              </Link>
            </p>
          )}

          {sumHint && (
            <p className={`text-xs font-semibold ${sumHint.ok ? 'text-accent-ink' : 'text-warn'}`}>
              {sumHint.text}
            </p>
          )}

          {preview.error && amountPaise > 0 && (
            <p className="text-xs font-medium text-danger">{preview.error}</p>
          )}

          {/* Live summary footer */}
          {preview.valid && amountPaise > 0 && (
            <div className="rounded-xl bg-surface border border-line px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span>
                My expense:{' '}
                <strong className="tabular text-accent-ink">{formatPaise(preview.mySharePaise)}</strong>
                {preview.mySharePaise === 0 && (
                  <span className="ml-1 text-ink-soft">(paid for friends only)</span>
                )}
              </span>
              <span className="tabular">
                Friends owe:{' '}
                <strong className="text-warn">{formatPaise(preview.friendsTotalPaise)}</strong>{' '}
                <span className="text-ink-soft">
                  ({preview.allocations.filter((a) => !a.isMe).length}{' '}
                  {preview.allocations.filter((a) => !a.isMe).length === 1 ? 'person' : 'people'})
                </span>
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
