'use client';

import { useState } from 'react';
import { CreditCard, Info, X } from 'lucide-react';

import { marketingApi } from '../api';

/** What is already saved for the month, if anything. */
export interface MonthBudget {
  isSet: boolean;
  plannedAmount: number | null;
  notes?: string;
  setByName?: string | null;
  setAt?: string | null;
}

/** "2026-12" → "December 2026" */
export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  if (!y || !m) return month;
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

export function formatRupees(n: number): string {
  return `₹${Math.round(n).toLocaleString('en-IN')}`;
}

/** Turns the getBudget response into a MonthBudget. */
export function toMonthBudget(res: any): MonthBudget {
  const b = res?.data ?? res;
  const isSet = Boolean(b?.isSet ?? (b?._id && b?.plannedAmount != null));
  return {
    isSet,
    plannedAmount: isSet ? Number(b.plannedAmount) : null,
    notes: b?.notes || '',
    setByName: b?.approvedBy && typeof b.approvedBy === 'object' ? b.approvedBy.name : null,
    setAt: b?.updatedAt || b?.createdAt || null,
  };
}

/**
 * The one place a month's marketing budget is set. Explains how budgets work,
 * shows what is already saved and what has been spent, and saves it.
 */
export default function SetBudgetModal({
  month,
  current,
  spentSoFar,
  onClose,
  onSaved,
}: {
  month: string;
  current: MonthBudget | null;
  spentSoFar: number;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const [amount, setAmount] = useState<string>(
    current?.isSet && current.plannedAmount != null ? String(current.plannedAmount) : '',
  );
  const [notes, setNotes] = useState(current?.notes || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const value = Number(amount);
  const valid = amount.trim() !== '' && Number.isFinite(value) && value > 0;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) {
      setError('Enter the amount you plan to spend this month (more than ₹0).');
      return;
    }
    try {
      setSaving(true);
      setError(null);
      await marketingApi.setBudget({
        month,
        period: 'Monthly',
        plannedAmount: Math.round(value),
        notes: notes.trim() || undefined,
      });
      await onSaved();
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Could not save the budget. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-start justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <CreditCard className="h-4 w-4 text-[#8B2424]" />
              {current?.isSet ? 'Change' : 'Set'} budget for {monthLabel(month)}
            </h3>
            {current?.isSet && current.plannedAmount != null && (
              <p className="mt-0.5 text-xs text-slate-500">
                Now {formatRupees(current.plannedAmount)}
                {current.setByName ? ` · set by ${current.setByName}` : ''}
                {current.setAt
                  ? ` on ${new Date(current.setAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`
                  : ''}
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={save} className="space-y-4 px-5 py-4">
          <BudgetGuide />

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Planned amount for {monthLabel(month)} (₹) *
            </label>
            <input
              type="number"
              min="1"
              step="1"
              inputMode="numeric"
              autoFocus
              placeholder="e.g. 150000"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#8B2424]"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              {valid ? <>= <span className="font-semibold text-slate-700">{formatRupees(value)}</span> · </> : null}
              Already spent this month: <span className="font-semibold text-slate-700">{formatRupees(spentSoFar)}</span>
              {valid && spentSoFar > value && (
                <span className="font-semibold text-rose-600"> — more than this budget</span>
              )}
            </p>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Notes (optional)</label>
            <input
              type="text"
              maxLength={200}
              placeholder="e.g. Diwali push: extra ₹50,000 for hoardings"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#8B2424]"
            />
          </div>

          {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{error}</p>}

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !valid}
              className="cursor-pointer rounded-lg bg-[#8B2424] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#721c1c] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? 'Saving…' : current?.isSet ? 'Update budget' : 'Save budget'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/** Short "how it works" — shown in the modal and on the page when no budget is set. */
export function BudgetGuide({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`rounded-lg border border-blue-100 bg-blue-50/60 ${compact ? 'p-3' : 'p-3.5'} text-xs text-slate-700`}>
      <p className="mb-1.5 flex items-center gap-1.5 font-semibold text-blue-900">
        <Info className="h-3.5 w-3.5" />
        How the marketing budget works
      </p>
      <ol className="list-decimal space-y-1 pl-4 marker:font-semibold marker:text-blue-800">
        <li>
          Pick the <b>month</b> at the top, then <b>Set Budget</b> and enter the total you plan to spend
          that month (ads, print, hoardings, events…).
        </li>
        <li>
          Add every payment with <b>Record Spend</b>. <b>Actual Spent</b>, <b>Remaining</b> and{' '}
          <b>Utilization</b> update on their own.
        </li>
        <li>
          There is <b>one budget per month</b> for the whole marketing team. Setting it again replaces
          that month&apos;s amount.
        </li>
      </ol>
    </div>
  );
}
