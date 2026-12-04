/**
 * Salary slip maths — pure functions, no database, so the rules are easy to test.
 *
 * All money is integer paise.
 *
 * How a slip is worked out:
 *   1. Monthly salary comes from the employee's salary structure.
 *   2. Per-day rate = monthly salary ÷ working days in the month (Sundays and holidays excluded).
 *   3. Attendance deductions:
 *        - absent days (and unpaid leave) × per-day rate          — automatic
 *        - working days before joining / after exit × per-day rate — automatic
 *        - half days HR counts × half the per-day rate              — set by HR on review
 *        - late-coming deduction amount                             — set by HR on review
 *   4. Earned salary = monthly salary − attendance deductions.
 *   5. PF and ESI are percentages of the earned salary.
 *   6. Net payable = earned salary − PF − ESI.
 */

export const DEFAULT_PF_PERCENT = 12;
export const DEFAULT_ESI_PERCENT = 0.75;

/** Per-day attendance facts for one employee in one month. */
export interface AttendanceDayInput {
  /** YYYY-MM-DD (business date, IST). */
  date: string;
  status?: 'Present' | 'Absent' | 'Leave' | 'Break' | 'Half-Day' | 'Late' | null;
  isLate?: boolean;
  lateMinutes?: number;
}

export interface AttendanceSummary {
  /** Working days in the whole month (excludes Sundays and holidays). */
  workingDays: number;
  /** Working days the person wasn't employed for (before joining / after exit). */
  notEmployedDays: number;
  presentDays: number;
  halfDays: number;
  /** Days they checked in after the grace period (a late half-day counts here too). */
  lateDays: number;
  /** Total minutes late across the month. */
  lateMinutes: number;
  /** Working days with no attendance and no approved leave (includes upcomingDays). */
  absentDays: number;
  paidLeaveDays: number;
  /** Leave approved outside the allocated pool (probation) — unpaid. */
  unpaidLeaveDays: number;
  holidays: number;
  /** Of absentDays, how many are still to come (today or later, current month) with no attendance yet. */
  upcomingDays: number;
}

export interface SummarizeAttendanceInput {
  year: number;
  /** 1–12 */
  month: number;
  /** Today's business date, YYYY-MM-DD — today and later with no attendance are "upcoming" (still counted absent). */
  today: string;
  records: AttendanceDayInput[];
  holidayDates: Set<string>;
  paidLeaveDates: Set<string>;
  unpaidLeaveDates: Set<string>;
  joinDate?: string | null;
  exitDate?: string | null;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Every YYYY-MM-DD in the month, with its weekday (0 = Sunday). */
export function daysInMonth(year: number, month: number): Array<{ date: string; weekday: number }> {
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const out: Array<{ date: string; weekday: number }> = [];
  for (let d = 1; d <= count; d++) {
    out.push({ date: `${year}-${pad(month)}-${pad(d)}`, weekday: new Date(Date.UTC(year, month - 1, d)).getUTCDay() });
  }
  return out;
}

export function summarizeAttendance(input: SummarizeAttendanceInput): AttendanceSummary {
  const byDate = new Map(input.records.map((r) => [r.date, r]));
  const s: AttendanceSummary = {
    workingDays: 0,
    notEmployedDays: 0,
    presentDays: 0,
    halfDays: 0,
    lateDays: 0,
    lateMinutes: 0,
    absentDays: 0,
    paidLeaveDays: 0,
    unpaidLeaveDays: 0,
    holidays: 0,
    upcomingDays: 0,
  };

  for (const { date, weekday } of daysInMonth(input.year, input.month)) {
    if (weekday === 0) continue; // Sunday
    if (input.holidayDates.has(date)) {
      s.holidays++;
      continue;
    }
    s.workingDays++;

    if ((input.joinDate && date < input.joinDate) || (input.exitDate && date > input.exitDate)) {
      s.notEmployedDays++;
      continue;
    }

    const rec = byDate.get(date);
    if (input.unpaidLeaveDates.has(date)) {
      s.unpaidLeaveDays++;
      continue;
    }
    if (input.paidLeaveDates.has(date) || rec?.status === 'Leave') {
      s.paidLeaveDays++;
      continue;
    }

    if (rec && rec.status !== 'Absent') {
      if (rec.status === 'Half-Day') s.halfDays++;
      else s.presentDays++;
      if (rec.isLate || rec.status === 'Late') {
        s.lateDays++;
        s.lateMinutes += Math.max(0, Math.round(rec.lateMinutes ?? 0));
      }
      continue;
    }

    // Not present = absent, including days still to come in a running month: salary is only
    // earned for days actually attended. Re-syncing as the month goes on reduces this.
    if (date >= input.today) s.upcomingDays++;
    s.absentDays++;
  }

  return s;
}

/** What HR decides on review. Anything left out uses the automatic value. */
export interface SlipAdjustments {
  /** Absent days to deduct (defaults to absent + unpaid leave). */
  absentDaysCounted?: number;
  /** Half days to deduct (default 0 until HR reviews). */
  halfDaysCounted?: number;
  /** Override the half-day amount (defaults to halfDaysCounted × ½ per-day rate). */
  halfDayDeduction?: number;
  lateDaysCounted?: number;
  /** Total late time HR is counting, in minutes (for the slip). */
  lateMinutesCounted?: number;
  /** Late-coming amount HR deducts, in paise. */
  lateDeduction?: number;
}

export interface SlipStructure {
  monthlySalary: number;
  pfEnabled: boolean;
  pfPercent: number;
  esiEnabled: boolean;
  esiPercent: number;
}

export interface SlipBreakdown {
  perDayRate: number;
  absentDaysCounted: number;
  absentDeduction: number;
  notEmployedDeduction: number;
  halfDaysCounted: number;
  halfDayDeduction: number;
  lateDaysCounted: number;
  lateMinutesCounted: number;
  lateDeduction: number;
  /** Monthly salary minus all attendance deductions. */
  earnedSalary: number;
  pfAmount: number;
  esiAmount: number;
  /** Attendance deductions + PF + ESI. */
  totalDeductions: number;
  netPayable: number;
}

const nonNeg = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 0);

export function computeSlip(
  structure: SlipStructure,
  attendance: Pick<AttendanceSummary, 'workingDays' | 'notEmployedDays' | 'absentDays' | 'unpaidLeaveDays'>,
  adj: SlipAdjustments = {},
): SlipBreakdown {
  const monthly = Math.max(0, Math.round(structure.monthlySalary));
  const perDayRate = attendance.workingDays > 0 ? monthly / attendance.workingDays : 0;

  const absentDaysCounted = adj.absentDaysCounted ?? attendance.absentDays + attendance.unpaidLeaveDays;
  const halfDaysCounted = nonNeg(adj.halfDaysCounted);
  const lateDaysCounted = nonNeg(adj.lateDaysCounted);

  let absentDeduction = Math.round(nonNeg(absentDaysCounted) * perDayRate);
  const notEmployedDeduction = Math.round(attendance.notEmployedDays * perDayRate);
  let halfDayDeduction =
    adj.halfDayDeduction !== undefined ? Math.round(nonNeg(adj.halfDayDeduction)) : Math.round(halfDaysCounted * perDayRate * 0.5);
  let lateDeduction = Math.round(nonNeg(adj.lateDeduction));

  // Never deduct more than the month's salary.
  let remaining = monthly - notEmployedDeduction;
  absentDeduction = Math.min(absentDeduction, Math.max(0, remaining));
  remaining -= absentDeduction;
  halfDayDeduction = Math.min(halfDayDeduction, Math.max(0, remaining));
  remaining -= halfDayDeduction;
  lateDeduction = Math.min(lateDeduction, Math.max(0, remaining));
  remaining -= lateDeduction;

  const earnedSalary = Math.max(0, remaining);
  const pfAmount = structure.pfEnabled ? Math.round((earnedSalary * nonNeg(structure.pfPercent)) / 100) : 0;
  const esiAmount = structure.esiEnabled ? Math.round((earnedSalary * nonNeg(structure.esiPercent)) / 100) : 0;
  const netPayable = Math.max(0, earnedSalary - pfAmount - esiAmount);

  return {
    perDayRate: Math.round(perDayRate),
    absentDaysCounted: nonNeg(absentDaysCounted),
    absentDeduction,
    notEmployedDeduction,
    halfDaysCounted,
    halfDayDeduction,
    lateDaysCounted,
    lateMinutesCounted: nonNeg(adj.lateMinutesCounted),
    lateDeduction,
    earnedSalary,
    pfAmount,
    esiAmount,
    totalDeductions: monthly - netPayable,
    netPayable,
  };
}

/** A slip needs HR to look at it when there are half days or late arrivals to decide on. */
export function needsReview(attendance: Pick<AttendanceSummary, 'halfDays' | 'lateDays'>): boolean {
  return attendance.halfDays > 0 || attendance.lateDays > 0;
}

/** PF / ESI on the full monthly salary — used for the structure preview. */
export function statutoryOnFull(structure: SlipStructure): { pfAmount: number; esiAmount: number; net: number } {
  const monthly = Math.max(0, Math.round(structure.monthlySalary));
  const pfAmount = structure.pfEnabled ? Math.round((monthly * nonNeg(structure.pfPercent)) / 100) : 0;
  const esiAmount = structure.esiEnabled ? Math.round((monthly * nonNeg(structure.esiPercent)) / 100) : 0;
  return { pfAmount, esiAmount, net: Math.max(0, monthly - pfAmount - esiAmount) };
}
