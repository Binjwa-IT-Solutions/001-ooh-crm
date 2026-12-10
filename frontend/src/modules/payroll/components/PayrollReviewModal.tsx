'use client';

import React, { useMemo, useState } from 'react';
import { Button, Alert } from '@/shared/ui';
import type { Payroll } from '../types';
import { payrollApi } from '../api';
import { X, ClipboardCheck, RefreshCw } from 'lucide-react';
import { InternSlipReviewModal } from './InternSlipReviewModal';

interface PayrollReviewModalProps {
  payroll: Payroll;
  onClose: () => void;
  onSaved: (updated: Payroll) => void;
}

const inr = (paise: number) =>
  `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const hm = (mins: number) => `${Math.floor(mins / 60)}h ${Math.round(mins % 60)}m`;
const n = (s: string) => Math.max(0, parseFloat(s) || 0);
const inputCls =
  'w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-mono focus:border-[#6E1D1D] focus:outline-none';

/**
 * HR / admin review of one salary slip. Attendance for the month is shown; HR
 * decides how many half days and late arrivals to deduct and how much, the
 * live preview recomputes PF / ESI on what's left, then Save (or Save & Download).
 */
export function PayrollReviewModal(props: PayrollReviewModalProps) {
  // Interns: no deductions — HR just enters the amount to pay.
  if (props.payroll.isIntern) return <InternSlipReviewModal {...props} />;
  return <RegularSlipReviewModal {...props} />;
}

function RegularSlipReviewModal({ payroll: initial, onClose, onSaved }: PayrollReviewModalProps) {
  const [payroll, setPayroll] = useState(initial);
  const att = payroll.attendance;
  const b = payroll.breakdown;
  const snap = payroll.salaryStructureSnapshot;
  const monthly = snap.grossSalary;
  const perDay = att && att.workingDays > 0 ? monthly / att.workingDays : 0;
  const reviewed = payroll.reviewStatus === 'reviewed';

  const [absentDays, setAbsentDays] = useState(String(b?.absentDaysCounted ?? 0));
  const [halfDays, setHalfDays] = useState(String(reviewed ? b?.halfDaysCounted ?? 0 : att?.halfDays ?? 0));
  const [halfAmount, setHalfAmount] = useState<string | null>(
    reviewed && b ? String(b.halfDayDeduction / 100) : null,
  );
  const [lateDays, setLateDays] = useState(String(reviewed ? b?.lateDaysCounted ?? 0 : att?.lateDays ?? 0));
  const [lateMinutes, setLateMinutes] = useState(
    String(reviewed ? b?.lateMinutesCounted ?? 0 : att?.lateMinutes ?? 0),
  );
  const [lateAmount, setLateAmount] = useState(String((b?.lateDeduction ?? 0) / 100));
  const [note, setNote] = useState(payroll.reviewNote || '');
  const [saving, setSaving] = useState<false | 'save' | 'download' | 'refresh'>(false);
  const [error, setError] = useState<string | null>(null);

  const autoHalf = Math.round(n(halfDays) * perDay * 0.5);
  const halfPaise = halfAmount === null ? autoHalf : Math.round(n(halfAmount) * 100);

  // Same order as the server: attendance deductions, then PF / ESI on what's left.
  const preview = useMemo(() => {
    // Each deduction is capped at what's left so the salary never goes below zero.
    const cap = (x: number, left: number) => Math.min(Math.max(0, x), Math.max(0, left));
    const start = monthly - (b?.notEmployedDeduction ?? 0);
    const absent = cap(Math.round(n(absentDays) * perDay), start);
    const half = cap(halfPaise, start - absent);
    const late = cap(Math.round(n(lateAmount) * 100), start - absent - half);
    const earned = Math.max(0, start - absent - half - late);
    const pf = snap.pfEnabled ? Math.round((earned * (snap.pfPercent ?? 0)) / 100) : 0;
    const esi = snap.esiEnabled ? Math.round((earned * (snap.esiPercent ?? 0)) / 100) : 0;
    return { absent, half, late, earned, pf, esi, net: Math.max(0, earned - pf - esi) };
  }, [monthly, b?.notEmployedDeduction, absentDays, perDay, halfPaise, lateAmount, snap]);

  const payload = (refreshAttendance = false) => ({
    absentDaysCounted: n(absentDays),
    halfDaysCounted: n(halfDays),
    halfDayDeduction: halfPaise,
    lateDaysCounted: n(lateDays),
    lateMinutesCounted: n(lateMinutes),
    lateDeduction: Math.round(n(lateAmount) * 100),
    reviewNote: note.trim(),
    refreshAttendance,
  });

  const id = payroll.id || payroll._id || payroll.payslipNumber;

  const save = async (mode: 'save' | 'download') => {
    setError(null);
    setSaving(mode);
    try {
      const res = await payrollApi.reviewPayroll(id, payload());
      if (mode === 'download') {
        await payrollApi.downloadPayslipPdf(id, `payslip-${payroll.payslipNumber}.pdf`);
      }
      onSaved(res.payroll);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not save the slip');
    } finally {
      setSaving(false);
    }
  };

  /** Re-read the month's attendance (e.g. after HR corrected a punch) and reset the counts to it. */
  const refresh = async () => {
    setError(null);
    setSaving('refresh');
    try {
      const res = await payrollApi.reviewPayroll(id, { refreshAttendance: true });
      const p = res.payroll;
      setPayroll(p);
      setAbsentDays(String(p.breakdown?.absentDaysCounted ?? 0));
      setHalfDays(String(p.attendance?.halfDays ?? 0));
      setHalfAmount(null);
      setLateDays(String(p.attendance?.lateDays ?? 0));
      setLateMinutes(String(p.attendance?.lateMinutes ?? 0));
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

  const row = (label: string, amount: number, negative = true, strong = false) => (
    <div className={`flex justify-between ${strong ? 'font-bold' : ''}`}>
      <span className={negative ? 'text-rose-700' : 'text-slate-700'}>{label}</span>
      <span className={`font-mono ${negative ? 'text-rose-700' : 'text-slate-900'}`}>
        {negative && amount > 0 ? '− ' : ''}
        {inr(amount)}
      </span>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="relative w-full max-w-3xl rounded-2xl bg-white shadow-2xl max-h-[94vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 bg-slate-50">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="h-5 w-5 text-[#6E1D1D]" />
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Review salary slip · {payroll.employeeId?.fullName}
              </h3>
              <p className="text-[11px] text-slate-500">
                {payroll.periodLabel} · {payroll.payslipNumber}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 p-1">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {error && <Alert tone="error">{error}</Alert>}

          {/* Attendance */}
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
                {stat('Leave', `${att.paidLeaveDays}${att.unpaidLeaveDays ? ` + ${att.unpaidLeaveDays} unpaid` : ''}`)}
              </div>
            ) : (
              <p className="text-xs text-slate-500">No attendance on this slip yet — use Re-sync.</p>
            )}
            {att && (att.holidays > 0 || att.notEmployedDays > 0 || att.upcomingDays > 0) && (
              <p className="mt-1.5 text-[11px] text-slate-500">
                {[
                  att.holidays > 0 && `${att.holidays} holiday(s) excluded`,
                  att.notEmployedDays > 0 && `${att.notEmployedDays} working day(s) before joining / after exit`,
                  att.upcomingDays > 0 &&
                    `${att.upcomingDays} of the absent day(s) are still to come this month — counted as absent until attended (use Re-sync)`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
            <p className="mt-1 text-[11px] text-slate-500">
              Per-day rate: <strong className="font-mono">{inr(perDay)}</strong> (monthly salary ÷ working days)
            </p>
          </section>

          {/* Deductions HR decides */}
          <section className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Deductions</h4>

            <div className="grid grid-cols-3 gap-3 items-end">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Absent days counted</label>
                <input type="number" min="0" step="0.5" value={absentDays} onChange={(e) => setAbsentDays(e.target.value)} className={inputCls} />
              </div>
              <div className="col-span-2 text-xs text-slate-500 pb-2">
                Includes unpaid (probation) leave. Deduction: <strong className="font-mono text-rose-700">{inr(preview.absent)}</strong>
              </div>
            </div>

            <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-3 grid grid-cols-3 gap-3 items-end">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Half days counted</label>
                <input type="number" min="0" step="1" value={halfDays} onChange={(e) => setHalfDays(e.target.value)} className={inputCls} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Half-day deduction (₹)</label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={halfAmount ?? String(Math.round(autoHalf) / 100)}
                  onChange={(e) => setHalfAmount(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div className="text-[11px] text-slate-500 pb-2">
                Suggested: {inr(autoHalf)} (½ day each)
                {halfAmount !== null && (
                  <button type="button" onClick={() => setHalfAmount(null)} className="ml-1 text-[#6E1D1D] hover:underline">
                    use
                  </button>
                )}
              </div>
            </div>

            <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-3 grid grid-cols-3 gap-3 items-end">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Late days counted</label>
                <input type="number" min="0" step="1" value={lateDays} onChange={(e) => setLateDays(e.target.value)} className={inputCls} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Total late time (minutes)</label>
                <input type="number" min="0" step="1" value={lateMinutes} onChange={(e) => setLateMinutes(e.target.value)} className={inputCls} />
                <span className="text-[11px] text-slate-500">= {hm(n(lateMinutes))}</span>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Late deduction (₹)</label>
                <input type="number" min="0" step="1" value={lateAmount} onChange={(e) => setLateAmount(e.target.value)} className={inputCls} />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Note (optional)</label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. 2 half days waived — client visit"
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-[#6E1D1D] focus:outline-none"
              />
            </div>
          </section>

          {/* Calculation */}
          <section className="rounded-xl border border-[#6E1D1D]/30 bg-[#FDF8F8] p-4 text-xs space-y-1">
            {row('Monthly salary', monthly, false)}
            {(b?.notEmployedDeduction ?? 0) > 0 && row(`Days not employed (${att?.notEmployedDays})`, b!.notEmployedDeduction)}
            {row(`Absent (${n(absentDays)} day(s))`, preview.absent)}
            {row(`Half days (${n(halfDays)})`, preview.half)}
            {row(`Late coming (${n(lateDays)} day(s), ${hm(n(lateMinutes))})`, preview.late)}
            <div className="border-t border-slate-200 pt-1">{row('Salary after attendance', preview.earned, false, true)}</div>
            {snap.pfEnabled && row(`PF (${snap.pfPercent}%)`, preview.pf)}
            {snap.esiEnabled && row(`ESI (${snap.esiPercent}%)`, preview.esi)}
            <div className="flex justify-between border-t border-[#6E1D1D]/30 pt-2 text-sm font-bold text-[#6E1D1D]">
              <span>Net Payable Salary</span>
              <span className="font-mono">{inr(preview.net)}</span>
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
