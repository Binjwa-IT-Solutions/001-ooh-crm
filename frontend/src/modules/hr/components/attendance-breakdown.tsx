'use client';

/**
 * Full day breakdown for one attendance record: shift, late, every break,
 * gross / break / net hours and overtime. Used in Attendance Metrics (detail
 * modal) and in the Attendance Reports calendar.
 *
 * Overtime rule: net hours (breaks deducted) above the required 8 hours.
 * For someone still working, numbers are calculated live up to "now".
 */

const DEFAULT_REQUIRED_HOURS = 8;

export interface BreakdownInput {
  checkInTime?: string | Date | null;
  checkOutTime?: string | Date | null;
  status?: string;
  shiftStart?: string | null; // "10:00"
  shiftEnd?: string | null; // "18:00"
  requiredHours?: number | null;
  breaks?: Array<{ type?: string; startTime: string | number | Date; endTime?: string | number | Date | null; durationMinutes?: number }> | null;
  totalHours?: number | null;
  actualHours?: number | null;
  overtimeHours?: number | null;
  /** Grace minutes for this record (saved at check-in, else the department's current setting). */
  graceMinutes?: number | null;
  /** The server's verdict at check-in. Missing on older records. */
  isLate?: boolean | null;
  lateMinutes?: number | null;
}

export interface Breakdown {
  lateMinutes: number; // 0 when on time / unknown
  earlyLeaveMinutes: number;
  grossMinutes: number;
  breakMinutes: number;
  netMinutes: number;
  overtimeMinutes: number;
  shortMinutes: number; // below required hours (only once checked out)
  requiredMinutes: number;
  onBreak: { type: string; since: Date; minutes: number } | null;
  live: boolean; // still working, numbers are up to now
  breaks: Array<{ type: string; start: Date; end: Date | null; minutes: number }>;
}

/**
 * Grace used only when neither the record nor the department has one: the same
 * default the server uses for a department HR has never configured.
 */
export const DEFAULT_GRACE_MINUTES = 15;

/**
 * Was this check-in late, and by how much? The server judges lateness at check-in with
 * HR's grace setting for that day and saves isLate / lateMinutes, so that verdict is
 * used as-is. Only older records without it are worked out here, from the shift start
 * and the grace minutes passed in (record's own, else department's, else default).
 */
export function lateVerdict(r: {
  checkInTime?: string | Date | null;
  shiftStart?: string | null;
  graceMinutes?: number | null;
  isLate?: boolean | null;
  lateMinutes?: number | null;
  status?: string;
}): { isLate: boolean; lateMinutes: number | null } {
  if (!r.checkInTime) return { isLate: r.status === 'Late', lateMinutes: null };
  const inAt = new Date(r.checkInTime);
  const start = atClock(inAt, r.shiftStart);
  const grace = r.graceMinutes ?? DEFAULT_GRACE_MINUTES;
  const computed = start ? Math.max(0, Math.round((inAt.getTime() - start.getTime()) / 60000) - grace) : null;

  if (typeof r.isLate === 'boolean') {
    if (r.isLate) return { isLate: true, lateMinutes: r.lateMinutes ?? computed ?? 0 };
    return { isLate: r.status === 'Late', lateMinutes: 0 };
  }
  // Older records: a late check-in may since have become 'Half-Day', so use the times
  return { isLate: r.status === 'Late' || (computed ?? 0) > 0, lateMinutes: computed };
}

function atClock(base: Date, hhmm?: string | null): Date | null {
  if (!hhmm) return null;
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h)) return null;
  const d = new Date(base);
  d.setHours(h, m || 0, 0, 0);
  return d;
}

const minsBetween = (a: Date, b: Date) => Math.max(0, Math.round((b.getTime() - a.getTime()) / 60000));

export function computeBreakdown(r: BreakdownInput, now: Date = new Date()): Breakdown | null {
  if (!r.checkInTime) return null;
  const inAt = new Date(r.checkInTime);
  const outAt = r.checkOutTime ? new Date(r.checkOutTime) : null;
  const live = !outAt;
  const end = outAt ?? now;
  const requiredMinutes = Math.round((r.requiredHours || DEFAULT_REQUIRED_HOURS) * 60);

  const breaks = (r.breaks || []).map((b) => {
    const start = new Date(b.startTime);
    const bEnd = b.endTime ? new Date(b.endTime) : null;
    const minutes = bEnd ? Math.round(Number(b.durationMinutes) || minsBetween(start, bEnd)) : minsBetween(start, end);
    return { type: b.type || 'Break', start, end: bEnd, minutes };
  });
  const running = breaks.find((b) => !b.end);

  const grossMinutes = live || r.totalHours == null ? minsBetween(inAt, end) : Math.round(r.totalHours * 60);
  const breakMinutes = breaks.reduce((acc, b) => acc + b.minutes, 0);
  const netMinutes =
    !live && r.actualHours != null ? Math.round(r.actualHours * 60) : Math.max(0, grossMinutes - breakMinutes);
  const overtimeMinutes =
    !live && r.overtimeHours != null ? Math.round(r.overtimeHours * 60) : Math.max(0, netMinutes - requiredMinutes);

  const shiftStart = atClock(inAt, r.shiftStart);
  const shiftEnd = atClock(inAt, r.shiftEnd);
  // The server's verdict when saved; older records are worked out from the times with the
  // record's / department's grace (a late check-in can since have become 'Half-Day').
  const lateMinutes = lateVerdict(r).lateMinutes ?? 0;
  const earlyLeaveMinutes = outAt && shiftEnd && outAt < shiftEnd ? minsBetween(outAt, shiftEnd) : 0;

  return {
    lateMinutes,
    earlyLeaveMinutes,
    grossMinutes,
    breakMinutes,
    netMinutes,
    overtimeMinutes,
    shortMinutes: live ? 0 : Math.max(0, requiredMinutes - netMinutes),
    requiredMinutes,
    onBreak: live && running ? { type: running.type, since: running.start, minutes: running.minutes } : null,
    live,
    breaks,
  };
}

export function fmtMins(mins: number): string {
  if (!mins) return '0m';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (!h) return `${m}m`;
  return m ? `${h}h ${String(m).padStart(2, '0')}m` : `${h}h`;
}

export function fmtClock(d: Date | string | null | undefined): string {
  if (!d) return '—';
  return new Date(d).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
}

function shiftLabel(hhmm?: string | null) {
  const d = atClock(new Date(), hhmm);
  return d ? fmtClock(d) : '—';
}

/** The visual breakdown card. */
export function AttendanceBreakdown({ record, now }: { record: BreakdownInput; now?: Date }) {
  const b = computeBreakdown(record, now);

  if (!b) {
    return <p className="text-xs text-slate-500">No check-in recorded for this day.</p>;
  }

  const row = (label: string, value: React.ReactNode, tone = 'text-slate-800') => (
    <div className="flex items-center justify-between gap-4">
      <dt className="text-slate-600">{label}</dt>
      <dd className={`font-semibold text-right ${tone}`}>{value}</dd>
    </div>
  );

  return (
    <div className="space-y-3 text-xs">
      {/* Shift + punctuality */}
      <div className="rounded-xl border border-slate-100 bg-slate-50 p-3 space-y-1.5">
        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Shift & timing</p>
        <dl className="space-y-1.5">
          {row('Shift', `${shiftLabel(record.shiftStart)} – ${shiftLabel(record.shiftEnd)}`)}
          {row(
            'Check In',
            <>
              {fmtClock(record.checkInTime)}{' '}
              {b.lateMinutes > 0 ? (
                <span className="text-amber-700">(Late by {fmtMins(b.lateMinutes)})</span>
              ) : (
                <span className="text-emerald-600">(On time)</span>
              )}
            </>,
          )}
          {row(
            'Check Out',
            b.live ? (
              <span className="text-emerald-700">Still working</span>
            ) : (
              <>
                {fmtClock(record.checkOutTime)}
                {b.earlyLeaveMinutes > 0 && <span className="text-rose-600"> (Left {fmtMins(b.earlyLeaveMinutes)} early)</span>}
              </>
            ),
          )}
        </dl>
      </div>

      {/* Breaks */}
      <div className="rounded-xl border border-slate-100 bg-slate-50 p-3 space-y-1.5">
        <div className="flex items-center justify-between">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Breaks ({b.breaks.length})</p>
          <p className="font-semibold text-slate-700">Total {fmtMins(b.breakMinutes)}</p>
        </div>
        {b.breaks.length === 0 ? (
          <p className="text-slate-500">No breaks taken.</p>
        ) : (
          <ul className="space-y-1">
            {b.breaks.map((br, i) => (
              <li key={i} className="flex items-center justify-between gap-3">
                <span className="text-slate-700">
                  {br.type} · {fmtClock(br.start)} – {br.end ? fmtClock(br.end) : <span className="text-amber-700 font-semibold">on break now</span>}
                </span>
                <span className={`font-semibold ${br.end ? 'text-slate-800' : 'text-amber-700'}`}>{fmtMins(br.minutes)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Hours */}
      <div className="rounded-xl border border-slate-100 bg-slate-50 p-3 space-y-1.5">
        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
          Hours {b.live && <span className="normal-case font-medium text-emerald-700">(live, up to now)</span>}
        </p>
        <dl className="space-y-1.5">
          {row('Total login time (check-in → check-out)', fmtMins(b.grossMinutes))}
          {row('Breaks', `− ${fmtMins(b.breakMinutes)}`)}
          {row('Net worked', fmtMins(b.netMinutes), 'text-slate-900')}
          {row('Required', fmtMins(b.requiredMinutes), 'text-slate-500')}
          {b.overtimeMinutes > 0
            ? row('Overtime', `+${fmtMins(b.overtimeMinutes)}`, 'text-emerald-700')
            : b.shortMinutes > 0
              ? row('Short by', fmtMins(b.shortMinutes), 'text-rose-600')
              : row('Overtime', 'None', 'text-slate-500')}
        </dl>
      </div>
    </div>
  );
}
