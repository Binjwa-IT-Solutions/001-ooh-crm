'use client';

import React, { useState } from 'react';
import { GraduationCap, RefreshCw, X } from 'lucide-react';

import { Alert, Button } from '@/shared/ui';
import { payrollApi } from '../api';
import type { Payroll } from '../types';

const inr = (paise: number) =>
  `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const hm = (mins: number) => `${Math.floor(mins / 60)}h ${Math.round(mins % 60)}m`;

/**
 * Review of an INTERN's slip (HR / admin / General Manager).
 * No tax regime, PF / ESI or attendance deductions apply: HR sees the amount
 * configured for the intern and the month's attendance, then types the amount
 * to pay. That exact amount becomes the net payable.
 */
export function InternSlipReviewModal({
  payroll: initial,
  onClose,
  onSaved,
}: {
  payroll: Payroll;
  onClose: () => void;
  onSaved: (updated: Payroll) => void;
}) {
  const [payroll, setPayroll] = useState(initial);
  const att = payroll.attendance;
  const configured = payroll.internConfiguredAmount ?? 0;
  const startAmount = payroll.internAmount ?? configured;

  const [amount, setAmount] = useState(startAmount ? String(startAmount / 100) : '');
  const [note, setNote] = useState(payroll.reviewNote || '');
  const [saving, setSaving] = useState<false | 'save' | 'download' | 'refresh'>(false);
  const [error, setError] = useState<string | null>(null);

  const id = payroll.id || payroll._id || payroll.payslipNumber;
  const amountPaise = Math.round(Math.max(0, parseFloat(amount) || 0) * 100);
  const valid = amount.trim() !== '' && Number.isFinite(parseFloat(amount)) && parseFloat(amount) >= 0;

  const save = async (mode: 'save' | 'download') => {
    if (!valid) {
      setError('Enter the amount to pay this intern (0 is allowed).');
      return;
    }
    setError(null);
    setSaving(mode);
    try {
      const res = await payrollApi.reviewPayroll(id, { internAmount: amountPaise, reviewNote: note.trim() });
      if (mode === 'download') await payrollApi.downloadPayslipPdf(id, `payslip-${payroll.payslipNumber}.pdf`);
      onSaved(res.payroll);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not save the slip');
    } finally {
      setSaving(false);
    }
  };

  /** Re-read the month's attendance (for reference only — the amount is not changed). */
  const refresh = async () => {
    setError(null);
    setSaving('refresh');
    try {
      setPayroll((await payrollApi.reviewPayroll(id, { refreshAttendance: true })).payroll);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not refresh attendance');
    } finally {
      setSaving(false);
    }
  };

  const stat = (label: string, value: React.ReactNode, tone = 'text-slate-900') => (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
      <div className="text-[10px] uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`text-sm font-bold font-mono ${tone}`}>{value}</div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="relative w-full max-w-2xl rounded-2xl bg-white shadow-2xl max-h-[94vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 bg-slate-50">
          <div className="flex items-center gap-2">
            <GraduationCap className="h-5 w-5 text-violet-700" />
            <div>
              <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                Intern salary slip · {payroll.employeeId?.fullName}
                <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-bold text-violet-800 border border-violet-300">
                  Intern
                </span>
              </h3>
              <p className="text-[11px] text-slate-500">
                {payroll.periodLabel} · {payroll.payslipNumber}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 p-1" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {error && <Alert tone="error">{error}</Alert>}

          <Alert tone="info">
            Interns are not under any tax regime or deduction. Whatever amount you enter is paid as-is — no PF, ESI,
            absent, half-day or late deductions.
          </Alert>

          {/* Configured amount */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Configured for this intern</p>
              <p className="text-xs text-slate-500">Monthly amount from their salary setup (reference only)</p>
            </div>
            <p className="text-lg font-bold font-mono text-slate-900">{configured > 0 ? inr(configured) : 'Not set'}</p>
          </div>

          {/* Attendance (reference) */}
          <section>
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Attendance this month</h4>
              <button
                type="button"
                onClick={refresh}
                disabled={!!saving}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#6E1D1D] hover:underline disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${saving === 'refresh' ? 'animate-spin' : ''}`} />
                Re-sync from attendance
              </button>
            </div>
            {att ? (
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {stat('Working days', att.workingDays)}
                {stat('Present', att.presentDays, 'text-emerald-700')}
                {stat('Half days', att.halfDays, att.halfDays ? 'text-amber-700' : undefined)}
                {stat('Late', `${att.lateDays} · ${hm(att.lateMinutes)}`, att.lateDays ? 'text-amber-700' : undefined)}
                {stat('Absent', att.absentDays, att.absentDays ? 'text-rose-700' : undefined)}
                {stat('Leave', `${att.paidLeaveDays}${att.unpaidLeaveDays ? ` + ${att.unpaidLeaveDays}` : ''}`)}
              </div>
            ) : (
              <p className="text-xs text-slate-500">No attendance on this slip yet — use Re-sync.</p>
            )}
            {att && (att.holidays > 0 || att.notEmployedDays > 0 || att.upcomingDays > 0) && (
              <p className="mt-1.5 text-[11px] text-slate-500">
                {[
                  att.holidays > 0 && `${att.holidays} holiday(s)`,
                  att.notEmployedDays > 0 && `${att.notEmployedDays} working day(s) before joining / after exit`,
                  att.upcomingDays > 0 && `${att.upcomingDays} day(s) still to come this month`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
          </section>

          {/* Amount HR decides */}
          <section className="rounded-xl border border-[#6E1D1D]/30 bg-[#FDF8F8] p-4 space-y-3">
            <div className="grid sm:grid-cols-2 gap-3 items-end">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Amount to pay (₹)</label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  autoFocus
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="e.g. 8000"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-base font-mono focus:border-[#6E1D1D] focus:outline-none"
                />
              </div>
              {configured > 0 && amountPaise !== configured && (
                <button
                  type="button"
                  onClick={() => setAmount(String(configured / 100))}
                  className="text-xs font-semibold text-[#6E1D1D] hover:underline text-left pb-2.5"
                >
                  Use configured amount ({inr(configured)})
                </button>
              )}
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Note (optional)</label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. 4 days absent — paid ₹8,000 instead of ₹10,000"
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-[#6E1D1D] focus:outline-none"
              />
            </div>
            <div className="flex justify-between border-t border-[#6E1D1D]/30 pt-2 text-sm font-bold text-[#6E1D1D]">
              <span>Net Payable (no deductions)</span>
              <span className="font-mono">{inr(amountPaise)}</span>
            </div>
          </section>

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-200">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="button" variant="secondary" isLoading={saving === 'download'} disabled={!!saving} onClick={() => save('download')}>
              Save & Download
            </Button>
            <Button
              type="button"
              isLoading={saving === 'save'}
              disabled={!!saving}
              onClick={() => save('save')}
              className="bg-[#6E1D1D] hover:bg-[#882424] text-white"
            >
              Save
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
