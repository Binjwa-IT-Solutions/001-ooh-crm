import React from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { Payroll } from '../types';

/** "Needs review" while a slip has half days / late arrivals for HR to decide; "Reviewed" once saved. */
export function ReviewTag({ payroll }: { payroll: Payroll }) {
  if (payroll.reviewStatus === 'needs_review') {
    const a = payroll.attendance;
    const what = [a?.halfDays ? `${a.halfDays} half day(s)` : '', a?.lateDays ? `${a.lateDays} late` : '']
      .filter(Boolean)
      .join(', ');
    return (
      <span
        title={what ? `To review: ${what}` : 'To review'}
        className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold bg-amber-50 text-amber-800 rounded-full border border-amber-300"
      >
        <AlertTriangle className="h-3 w-3" />
        Needs review{what ? ` · ${what}` : ''}
      </span>
    );
  }
  if (payroll.reviewStatus === 'reviewed') {
    return (
      <span
        title={payroll.reviewedByName ? `Reviewed by ${payroll.reviewedByName}` : undefined}
        className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold bg-emerald-50 text-emerald-800 rounded-full border border-emerald-200"
      >
        <CheckCircle2 className="h-3 w-3" />
        Reviewed
      </span>
    );
  }
  return null;
}
