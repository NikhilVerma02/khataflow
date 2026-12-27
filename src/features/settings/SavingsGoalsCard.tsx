import { Pencil, PiggyBank, Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useToast } from '../../components/Toast';
import { Button, Card, Field, Input } from '../../components/ui';
import {
  contributeToSavingsGoal,
  createSavingsGoal,
  formatUserError,
  softDeleteSavingsGoal,
  updateSavingsGoal,
} from '../../data';
import {
  computeGoalProgress,
  formatDisplayDate,
  formatPaise,
  getTodayLocalDate,
  parseRupeesToPaise,
  type SavingsGoal,
} from '../../domain';

export function SavingsGoalsCard({ goals }: { goals: SavingsGoal[] }) {
  const { showToast } = useToast();
  const today = getTodayLocalDate();

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [targetText, setTargetText] = useState('');
  const [savedText, setSavedText] = useState('0');
  const [targetDate, setTargetDate] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  const [contribId, setContribId] = useState<string | null>(null);
  const [contribText, setContribText] = useState('');

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setTargetText('');
    setSavedText('0');
    setTargetDate('');
    setNote('');
    setError('');
    setShowForm(false);
  };

  const openEdit = (g: SavingsGoal) => {
    setEditingId(g.id);
    setName(g.name);
    setTargetText(
      g.targetPaise % 100 === 0 ? String(g.targetPaise / 100) : (g.targetPaise / 100).toFixed(2),
    );
    setSavedText(
      g.savedPaise % 100 === 0 ? String(g.savedPaise / 100) : (g.savedPaise / 100).toFixed(2),
    );
    setTargetDate(g.targetDate ?? '');
    setNote(g.note);
    setError('');
    setShowForm(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const targetPaise = parseRupeesToPaise(targetText);
      const savedPaise = savedText.trim() ? parseRupeesToPaise(savedText) : 0;
      const payload = {
        name: name.trim(),
        targetPaise,
        savedPaise,
        targetDate: targetDate || undefined,
        note: note.trim(),
      };
      if (editingId) {
        await updateSavingsGoal(editingId, payload);
        showToast({ message: 'Savings goal updated', tone: 'success' });
      } else {
        await createSavingsGoal(payload);
        showToast({ message: 'Savings goal added', tone: 'success' });
      }
      resetForm();
    } catch (err) {
      setError(formatUserError(err, 'Please check the goal details.'));
    }
  };

  const handleContribute = async (goal: SavingsGoal, sign: 1 | -1) => {
    try {
      const paise = parseRupeesToPaise(contribText);
      if (paise <= 0) {
        showToast({ message: 'Enter an amount greater than ₹0.', tone: 'danger' });
        return;
      }
      await contributeToSavingsGoal(goal.id, sign * paise);
      setContribId(null);
      setContribText('');
      showToast({
        message:
          sign === 1
            ? `Added ${formatPaise(paise)} to ${goal.name}`
            : `Withdrew ${formatPaise(paise)} from ${goal.name}`,
        tone: 'success',
      });
    } catch (err) {
      showToast({ message: formatUserError(err, 'Enter a valid rupee amount.'), tone: 'danger' });
    }
  };

  return (
    <Card className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold inline-flex items-center gap-2">
            <PiggyBank className="h-4 w-4 text-accent-ink" />
            Savings goals
          </h2>
          <p className="text-xs text-ink-muted mt-0.5">
            Track emergency funds, trips, or gadgets with optional target dates.
          </p>
        </div>
        {!showForm && (
          <Button
            variant="secondary"
            onClick={() => {
              resetForm();
              setShowForm(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Add
          </Button>
        )}
      </div>

      {showForm && (
        <form
          onSubmit={(e) => void handleSave(e)}
          className="rounded-2xl border border-accent/30 bg-accent-soft/30 p-4 space-y-3"
        >
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Goal name" htmlFor="goal-name">
              <Input
                id="goal-name"
                placeholder="e.g. Emergency fund, Goa trip"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <Field label="Target amount (₹)" htmlFor="goal-target">
              <Input
                id="goal-target"
                type="text"
                inputMode="decimal"
                placeholder="e.g. 50000"
                value={targetText}
                onChange={(e) => setTargetText(e.target.value)}
                className="tabular"
              />
            </Field>
            <Field label="Already saved (₹)" htmlFor="goal-saved">
              <Input
                id="goal-saved"
                type="text"
                inputMode="decimal"
                value={savedText}
                onChange={(e) => setSavedText(e.target.value)}
                className="tabular"
              />
            </Field>
            <Field label="Target date (optional)" htmlFor="goal-date">
              <Input
                id="goal-date"
                type="date"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                className="tabular"
              />
            </Field>
            <Field label="Note (optional)" htmlFor="goal-note" className="sm:col-span-2">
              <Input
                id="goal-note"
                placeholder="Where this money sits (e.g. FD / liquid fund)"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </Field>
          </div>
          {error && <p className="text-xs font-medium text-danger">{error}</p>}
          <div className="flex gap-2 pt-1">
            <Button type="submit">{editingId ? 'Update goal' : 'Save goal'}</Button>
            <Button variant="ghost" onClick={resetForm}>
              Cancel
            </Button>
          </div>
        </form>
      )}

      {goals.length === 0 ? (
        <p className="text-xs text-ink-soft py-2">
          No savings goals yet. Add one to track progress right on your Home dashboard.
        </p>
      ) : (
        <div className="space-y-3">
          {goals.map((g) => {
            const prog = computeGoalProgress(g, today);
            return (
              <div key={g.id} className="rounded-2xl bg-surface-subtle/70 border border-line p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">{g.name}</p>
                    <p className="text-xs text-ink-muted tabular mt-0.5">
                      {formatPaise(g.savedPaise)} of {formatPaise(g.targetPaise)} ({prog.percentComplete}%)
                      {g.targetDate ? ` · By ${formatDisplayDate(g.targetDate)}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      variant="secondary"
                      className="min-h-[34px] text-xs px-2.5"
                      onClick={() => {
                        setContribId(contribId === g.id ? null : g.id);
                        setContribText('');
                      }}
                    >
                      ± ₹
                    </Button>
                    <button
                      type="button"
                      aria-label={`Edit ${g.name}`}
                      onClick={() => openEdit(g)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted hover:bg-surface cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${g.name}`}
                      onClick={() => void softDeleteSavingsGoal(g.id)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-soft hover:bg-danger-soft hover:text-danger cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="h-2.5 w-full rounded-full bg-surface overflow-hidden border border-line/60">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      prog.isComplete ? 'bg-emerald-500' : 'bg-accent'
                    }`}
                    style={{ width: `${prog.percentComplete}%` }}
                  />
                </div>

                {prog.suggestedPerMonthPaise !== null && !prog.isComplete && (
                  <p className="text-[11px] text-ink-soft tabular">
                    Save ~{formatPaise(prog.suggestedPerMonthPaise)}/month to reach goal on time ({prog.daysLeft} days left).
                  </p>
                )}
                {prog.isComplete && (
                  <p className="text-[11px] font-semibold text-accent-ink">Goal reached!</p>
                )}

                {contribId === g.id && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Input
                      type="text"
                      inputMode="decimal"
                      placeholder="Amount (₹)"
                      value={contribText}
                      onChange={(e) => setContribText(e.target.value)}
                      className="max-w-[140px] min-h-[38px] text-sm tabular"
                    />
                    <Button className="min-h-[38px] text-xs px-3" onClick={() => void handleContribute(g, 1)}>
                      + Add
                    </Button>
                    <Button
                      variant="secondary"
                      className="min-h-[38px] text-xs px-3"
                      onClick={() => void handleContribute(g, -1)}
                    >
                      − Withdraw
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
