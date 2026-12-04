'use client';

import React, { useState } from 'react';
import { Button, Alert } from '@/shared/ui';
import { toDateInput } from '@/modules/employees/format';
import type { Employee } from '@/modules/employees/types';
import type { SalaryStructure } from '../types';
import { payrollApi } from '../api';
import { X, CreditCard } from 'lucide-react';

interface SalaryConfigModalProps {
  employee: Employee;
  salary: SalaryStructure | null;
  onClose: () => void;
  onSuccess: (updated: SalaryStructure) => void;
}

export const DEFAULT_PF_PERCENT = 12;
export const DEFAULT_ESI_PERCENT = 0.75;

const rupees = (paise?: number | null) => (paise ? String(Math.round(paise / 100)) : '');
const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const inputCls =
  'w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-mono focus:border-[#6E1D1D] focus:outline-none disabled:bg-slate-50 disabled:text-slate-400';

/**
 * Salary structure: HR enters the total monthly salary (pre-filled from the
 * profile's Annual CTC ÷ 12), ticks PF / ESI with their percentages, then splits
 * the total into Basic, HRA, Travel Allowance and Other Allowances — which must
 * add up to the total before it can be saved.
 */
export function SalaryConfigModal({ employee, salary, onClose, onSuccess }: SalaryConfigModalProps) {
  const profileMonthly = employee.annualCtc ? Math.round(employee.annualCtc / 12) : 0;

  const [monthly, setMonthly] = useState(rupees(salary?.grossSalary || profileMonthly));
  const [pfEnabled, setPfEnabled] = useState(Boolean(salary?.pfEnabled));
  const [pfPercent, setPfPercent] = useState(String(salary?.pfPercent || DEFAULT_PF_PERCENT));
  const [esiEnabled, setEsiEnabled] = useState(Boolean(salary?.esiEnabled));
  const [esiPercent, setEsiPercent] = useState(String(salary?.esiPercent || DEFAULT_ESI_PERCENT));
  const [basic, setBasic] = useState(rupees(salary?.basicSalary));
  const [hra, setHra] = useState(rupees(salary?.hra));
  const [travel, setTravel] = useState(rupees(salary?.conveyance));
  const [other, setOther] = useState(rupees((salary?.otherAllowances ?? 0) + (salary?.bonus ?? 0)));
  const [effectiveFrom, setEffectiveFrom] = useState(
    salary ? toDateInput(salary.effectiveFrom) : new Date().toISOString().slice(0, 10),
  );
  const [notes, setNotes] = useState(salary?.notes || '');
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const num = (s: string) => Math.max(0, parseFloat(s) || 0);
  const monthlyNum = num(monthly);
  const annualCtc = monthlyNum * 12;
  const pfAmt = pfEnabled ? (monthlyNum * num(pfPercent)) / 100 : 0;
  const esiAmt = esiEnabled ? (monthlyNum * num(esiPercent)) / 100 : 0;
  const allocated = num(basic) + num(hra) + num(travel) + num(other);
  const unallocated = monthlyNum - allocated;
  const balanced = monthlyNum > 0 && Math.round(unallocated) === 0;

  /** Put whatever is left of the total into Other Allowances. */
  const fillRemainderIntoOther = () => {
    const rest = monthlyNum - num(basic) - num(hra) - num(travel);
    setOther(rest > 0 ? String(Math.round(rest)) : '0');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);

    if (monthlyNum <= 0) return setSaveError('Enter the total monthly salary first');
    if (!balanced) {
      return setSaveError(
        unallocated > 0
          ? `${inr(unallocated)} of the monthly salary is not allocated yet`
          : `Components are ${inr(-unallocated)} more than the monthly salary`,
      );
    }
    if (pfEnabled && num(pfPercent) <= 0) return setSaveError('Enter the PF percentage');
    if (esiEnabled && num(esiPercent) <= 0) return setSaveError('Enter the ESI percentage');

    const empId = employee?.id || (employee as { _id?: string })?._id || employee?.employeeCode;
    if (!empId) return setSaveError('Employee identifier not found');

    const paise = (s: string) => Math.round(num(s) * 100);
    setIsSaving(true);
    try {
      const res = await payrollApi.upsertEmployeeSalary(empId, {
        monthlySalary: paise(monthly),
        basicSalary: paise(basic),
        hra: paise(hra),
        conveyance: paise(travel),
        otherAllowances: paise(other),
        pfEnabled,
        pfPercent: pfEnabled ? num(pfPercent) : 0,
        esiEnabled,
        esiPercent: esiEnabled ? num(esiPercent) : 0,
        effectiveFrom: effectiveFrom || new Date().toISOString(),
        notes: notes.trim(),
      });
      onSuccess(res.salary);
    } catch (err: unknown) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save salary structure');
    } finally {
      setIsSaving(false);
    }
  };

  const component = (label: string, value: string, set: (v: string) => void, required = false) => (
    <div>
      <label className="block text-xs font-semibold text-slate-700 mb-1">
        {label} {required && <span className="text-red-500">*</span>}
      </label>
      <input
        type="number"
        min="0"
        step="1"
        required={required}
        value={value}
        onChange={(e) => set(e.target.value)}
        placeholder="0"
        disabled={monthlyNum <= 0}
        className={inputCls}
      />
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="relative w-full max-w-xl rounded-2xl bg-white shadow-2xl dark:bg-slate-900 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800 bg-slate-50">
          <div className="flex items-center gap-2">
            <CreditCard className="h-5 w-5 text-[#6E1D1D]" />
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {salary ? 'Edit Salary Structure' : 'Configure Salary Structure'}
            </h3>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 p-1">
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-6 space-y-5">
          {saveError && <Alert tone="error">{saveError}</Alert>}

          <div className="text-xs text-slate-600 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
            Employee: <strong className="text-slate-900">{employee.fullName}</strong> ({employee.employeeCode} ·{' '}
            {employee.department || 'No dept'} · {employee.designation || 'No designation'}). All figures are monthly
            Indian Rupees (₹).
          </div>

          {/* 1. Total salary */}
          <section className="space-y-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">1 · Total salary</h4>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Monthly Salary (₹) <span className="text-red-500">*</span>
                </label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  required
                  value={monthly}
                  onChange={(e) => setMonthly(e.target.value)}
                  placeholder="e.g. 30000"
                  className={inputCls}
                />
                {profileMonthly > 0 && Math.round(monthlyNum * 100) !== profileMonthly && (
                  <button
                    type="button"
                    onClick={() => setMonthly(rupees(profileMonthly))}
                    className="mt-1 text-[11px] text-[#6E1D1D] hover:underline"
                  >
                    Use profile CTC ({inr(profileMonthly / 100)} / month)
                  </button>
                )}
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Annual CTC (₹)</label>
                <div className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm font-mono text-slate-700">
                  {monthlyNum > 0 ? inr(annualCtc) : '—'}
                </div>
                <p className="mt-1 text-[11px] text-slate-500">Monthly × 12 — saved to the profile</p>
              </div>
            </div>
          </section>

          {/* 2. PF / ESI */}
          <section className="space-y-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">2 · Statutory deductions</h4>
            <div className="grid grid-cols-2 gap-4">
              {(
                [
                  ['PF deduction', pfEnabled, setPfEnabled, pfPercent, setPfPercent, pfAmt],
                  ['ESI deduction', esiEnabled, setEsiEnabled, esiPercent, setEsiPercent, esiAmt],
                ] as const
              ).map(([label, enabled, setEnabled, pct, setPct, amt]) => (
                <div key={label} className="rounded-lg border border-slate-200 p-3">
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                    <input
                      type="checkbox"
                      checked={enabled}
                      onChange={(e) => setEnabled(e.target.checked)}
                      className="h-4 w-4 accent-[#6E1D1D]"
                    />
                    {label}
                  </label>
                  <div className="mt-2 flex items-center gap-2">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      value={pct}
                      onChange={(e) => setPct(e.target.value)}
                      disabled={!enabled}
                      className={`${inputCls} w-24`}
                    />
                    <span className="text-xs text-slate-500">% of salary</span>
                  </div>
                  {enabled && monthlyNum > 0 && (
                    <p className="mt-1 text-[11px] text-rose-700 font-mono">− {inr(amt)} / month at full attendance</p>
                  )}
                </div>
              ))}
            </div>
          </section>

          {/* 3. Split */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">3 · Split the salary</h4>
              {monthlyNum > 0 && (
                <span
                  className={`text-[11px] font-semibold ${
                    balanced ? 'text-emerald-700' : unallocated > 0 ? 'text-amber-700' : 'text-rose-700'
                  }`}
                >
                  {balanced
                    ? '✓ Fully allocated'
                    : unallocated > 0
                      ? `${inr(unallocated)} left to allocate`
                      : `${inr(-unallocated)} over the total`}
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-4">
              {component('Basic Salary (₹)', basic, setBasic, true)}
              {component('House Rent Allowance (HRA) (₹)', hra, setHra)}
              {component('Travel Allowance (₹)', travel, setTravel)}
              <div>
                {component('Other Allowances (₹)', other, setOther)}
                {monthlyNum > 0 && !balanced && (
                  <button
                    type="button"
                    onClick={fillRemainderIntoOther}
                    className="mt-1 text-[11px] text-[#6E1D1D] hover:underline"
                  >
                    Put the rest here
                  </button>
                )}
              </div>
            </div>
          </section>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Effective From <span className="text-red-500">*</span>
              </label>
              <input
                type="date"
                required
                value={effectiveFrom}
                onChange={(e) => setEffectiveFrom(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-[#6E1D1D] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Notes</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Annual revision 2026"
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-[#6E1D1D] focus:outline-none"
              />
            </div>
          </div>

          {/* Preview */}
          <div className="rounded-xl border border-[#6E1D1D]/30 bg-[#FDF8F8] p-4 text-xs">
            <div className="font-semibold text-[#6E1D1D] mb-1">At full attendance:</div>
            <div className="grid grid-cols-3 gap-2 font-mono">
              <div>
                <span className="text-slate-500 block">Monthly salary:</span>
                <strong className="text-slate-900">{inr(monthlyNum)}</strong>
              </div>
              <div>
                <span className="text-slate-500 block">PF + ESI:</span>
                <strong className="text-rose-700">{inr(pfAmt + esiAmt)}</strong>
              </div>
              <div>
                <span className="text-slate-500 block">Take-home:</span>
                <strong className="text-[#6E1D1D]">{inr(Math.max(0, monthlyNum - pfAmt - esiAmt))}</strong>
              </div>
            </div>
            <p className="mt-2 text-[11px] text-slate-500">
              Each month the slip deducts absent days, half days and late coming first, then PF / ESI on what&apos;s left.
            </p>
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-200">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              isLoading={isSaving}
              disabled={!balanced}
              className="bg-[#6E1D1D] hover:bg-[#882424] text-white"
            >
              Save Salary Structure
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
