import mongoose, { type Types } from 'mongoose';

import type { RequestContext } from '../../core/context.js';
import { LoginApproval } from '../../core/auth/security-models.js';
import { Campaign, CampaignStatus } from '../campaigns/campaign.model.js';
import { CandidateModel, CANDIDATE_STATUSES } from '../candidates/candidates.model.js';
import { Employee } from '../employees/employees.model.js';
import Attendance from '../HR/models/attendance.model.js';
import ShiftConfig from '../HR/models/shift-config.model.js';
import { DEFAULT_SHIFT } from '../HR/services/attendance.service.js';
import Holiday from '../HR/models/holiday.model.js';
import { LeaveRequest, LeaveType } from '../HR/models/leave.model.js';
import { getBalanceForEmployee } from '../HR/services/leave.service.js';
import { Payroll } from '../payroll/payroll.model.js';
import { Proof } from '../proofs/proof.model.js';
import { AvailabilityStatus, Site } from '../sites/site.model.js';
import { Task } from '../tasks/task.model.js';
import { PowAtr } from '../pow-atrs/pow-atr.model.js';
import { PurchaseOrder } from '../purchase-orders/purchase-order.model.js';
import { PaymentOut } from '../finance/models/paymentOut.model.js';
import { Vendor } from '../vendors/vendor.model.js';
import { getAtrTeam, visibleCreatorIds, type AtrViewer } from '../sites/site.service.js';

/**
 * Role dashboards: the "what's in front of me" pages for people who don't
 * live in the finance numbers.
 *
 *   GET /api/dashboard/me   → My day (every user with an employee profile)
 *   GET /api/dashboard/hr   → HR desk (hr, admin)
 *   GET /api/dashboard/ops  → Operations desk (ops, admin, manager)
 *
 * Every number here comes from data the app already stores.
 */

// ---------------------------------------------------------------------------
// Date helpers (attendance rows are stored at server-local midnight)
// ---------------------------------------------------------------------------

function startOfDay(d = new Date()): Date {
  const c = new Date(d);
  c.setHours(0, 0, 0, 0);
  return c;
}
function addDays(d: Date, n: number): Date {
  const c = new Date(d);
  c.setDate(c.getDate() + n);
  return c;
}
function startOfMonth(d = new Date()): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}
function minutesOfDay(d: Date): number {
  return d.getHours() * 60 + d.getMinutes();
}
/** Minutes past the end of the grace period (shift start + grace). */
function lateMinutes(checkIn: Date | null | undefined, shiftStart: string | undefined, graceMinutes: number): number | null {
  if (!checkIn || !shiftStart) return null;
  const [h, m] = shiftStart.split(':').map(Number);
  if (Number.isNaN(h)) return null;
  const expected = new Date(checkIn);
  expected.setHours(h, m || 0, 0, 0);
  const pastStart = Math.round((checkIn.getTime() - expected.getTime()) / 60000);
  return Math.max(0, pastStart - graceMinutes);
}

/** HR's current grace minutes per department (used only for records saved without their own). */
async function graceByDepartment(): Promise<Map<string, number>> {
  const configs = await ShiftConfig.find({}).select('department graceMinutes').lean();
  return new Map(configs.map((c) => [c.department, c.graceMinutes ?? DEFAULT_SHIFT.graceMinutes]));
}

/**
 * Minutes late for a record, or null when it wasn't a late check-in. Uses the stored isLate /
 * lateMinutes when present; older records have neither (and a late check-in may have been
 * overwritten to 'Half-Day'), so fall back to the check-in time vs. the shift start.
 */
function lateBy(
  r: { isLate?: boolean; lateMinutes?: number; status?: string; checkInTime?: Date | null; shiftDetails?: { startTime?: string; graceMinutes?: number } | null },
  departmentGrace?: number,
): number | null {
  if (!r.checkInTime) return null;
  // The grace saved with the record wins; then HR's current setting; then the server default.
  const grace = r.shiftDetails?.graceMinutes ?? departmentGrace ?? DEFAULT_SHIFT.graceMinutes;
  const computed = lateMinutes(r.checkInTime, r.shiftDetails?.startTime, grace);
  // The server decided at check-in (isLate saved): trust it, never re-judge with another grace.
  if (typeof r.isLate === 'boolean') {
    if (r.isLate) return r.lateMinutes ?? computed ?? 0;
    return r.status === 'Late' ? 0 : null;
  }
  // Older records: no verdict saved
  if (r.status === 'Late') return computed ?? 0;
  return computed != null && computed > 0 ? computed : null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const iso = (d?: Date | null) => (d ? d.toISOString() : null);

async function upcomingHolidays(limit = 3) {
  const rows = await Holiday.find({ date: { $gte: startOfDay() }, deletedAt: null }).sort({ date: 1 }).limit(limit);
  return rows.map((h) => ({ name: h.name, date: h.date.toISOString() }));
}

// ---------------------------------------------------------------------------
// My day — for every employee
// ---------------------------------------------------------------------------

export async function getMyDashboard(ctx: RequestContext) {
  const employee = await Employee.findOne({ userId: ctx.user.id, deletedAt: null });
  if (!employee) {
    return { hasProfile: false as const, holidays: await upcomingHolidays() };
  }

  const today = startOfDay();
  const monthStart = startOfMonth();

  const [todayRecord, monthRecords, holidaysThisMonth, graces] = await Promise.all([
    Attendance.findOne({ employeeId: employee._id, date: today, deletedAt: null }),
    Attendance.find({ employeeId: employee._id, date: { $gte: monthStart, $lte: today }, deletedAt: null }),
    Holiday.find({ date: { $gte: monthStart, $lte: today }, deletedAt: null }),
    graceByDepartment(),
  ]);
  const deptGrace = employee.department ? graces.get(employee.department) : undefined;

  // This month so far
  let present = 0;
  let late = 0;
  let halfDay = 0;
  let leave = 0;
  let hours = 0;
  const checkIns: number[] = [];
  const lateMins: number[] = [];
  const recordDays = new Set<number>();

  for (const r of monthRecords) {
    recordDays.add(startOfDay(r.date).getTime());
    if (r.status === 'Leave') leave++;
    else if (r.status === 'Half-Day') halfDay++;
    else if (r.checkInTime || r.status === 'Present' || r.status === 'Late') present++;
    const lm = lateBy(r, deptGrace);
    if (lm != null) {
      late++;
      lateMins.push(lm);
    }
    if (r.checkInTime) checkIns.push(minutesOfDay(r.checkInTime));
    if (r.checkOutTime) hours += r.actualHours ?? r.totalHours ?? 0;
  }

  // Absent = past working days (Mon–Sat, not a holiday) with no record. Today doesn't count yet.
  const holidayDays = new Set(holidaysThisMonth.map((h) => startOfDay(h.date).getTime()));
  let absent = 0;
  let workingDays = 0;
  for (let d = new Date(monthStart); d <= today; d = addDays(d, 1)) {
    if (d.getDay() === 0 || holidayDays.has(d.getTime())) continue;
    workingDays++;
    if (d.getTime() < today.getTime() && !recordDays.has(d.getTime())) absent++;
  }

  // Leave
  const year = today.getFullYear();
  const [balances, pendingLeaves, nextLeave] = await Promise.all([
    getBalanceForEmployee(String(employee._id), year, ctx).catch(() => []),
    LeaveRequest.countDocuments({ employeeId: employee._id, status: 'Pending', deletedAt: null }),
    LeaveRequest.findOne({
      employeeId: employee._id,
      status: 'Approved',
      toDate: { $gte: today },
      deletedAt: null,
    }).sort({ fromDate: 1 }),
  ]);
  const nextLeaveType = nextLeave ? await LeaveType.findById(nextLeave.leaveTypeId).select('name') : null;

  // Tasks
  const openTaskFilter: Record<string, unknown> = { assignedTo: employee._id, status: { $ne: 'Completed' }, deletedAt: null };
  const [openTasks, overdueTasks, taskList] = await Promise.all([
    Task.countDocuments(openTaskFilter),
    Task.countDocuments({ ...openTaskFilter, deadline: { $lt: today } }),
    Task.find(openTaskFilter).sort({ deadline: 1 }).limit(5).select('title type deadline status'),
  ]);

  const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);

  return {
    hasProfile: true as const,
    employee: { name: employee.fullName, department: employee.department, designation: employee.designation },
    today: {
      status: todayRecord?.status ?? null,
      checkInTime: iso(todayRecord?.checkInTime),
      checkOutTime: iso(todayRecord?.checkOutTime),
      lateMinutes: todayRecord ? lateBy(todayRecord, deptGrace) : null,
      isSunday: today.getDay() === 0,
    },
    month: {
      workingDays,
      present,
      late,
      halfDay,
      leave,
      absent,
      hoursWorked: round1(hours),
      avgCheckInMinutes: avg(checkIns),
      avgLateMinutes: avg(lateMins),
      totalLateMinutes: lateMins.reduce((a, b) => a + b, 0),
    },
    leave: {
      balances: balances
        .filter((b) => b.allocated > 0 || b.balance > 0)
        .map((b) => ({ type: b.leaveTypeName, balance: b.balance, allocated: b.allocated + b.carriedForward, used: b.used })),
      pending: pendingLeaves,
      next: nextLeave
        ? {
            type: nextLeaveType?.name ?? 'Leave',
            fromDate: nextLeave.fromDate.toISOString(),
            toDate: nextLeave.toDate.toISOString(),
            days: nextLeave.days,
          }
        : null,
    },
    tasks: {
      open: openTasks,
      overdue: overdueTasks,
      items: taskList.map((t) => ({
        id: String(t._id),
        title: t.title,
        type: t.type,
        status: t.status,
        deadline: t.deadline.toISOString(),
      })),
    },
    holidays: await upcomingHolidays(),
  };
}

// ---------------------------------------------------------------------------
// HR desk
// ---------------------------------------------------------------------------

export async function getHrDashboard() {
  const today = startOfDay();
  const weekEnd = addDays(today, 7);
  const monthStart = startOfMonth();

  // "On Notice" people still work here: they count in headcount and attendance.
  const activeEmployees = await Employee.find({ status: { $in: ['Active', 'On Notice'] }, deletedAt: null }).select(
    'fullName department designation dateOfJoining dateOfBirth mobile status dateOfExit onInternship',
  );
  const nameById = new Map(activeEmployees.map((e) => [String(e._id), e.fullName]));
  const activeIds = activeEmployees.map((e) => e._id);
  const total = activeEmployees.length;
  // Only people who have already joined are expected at work.
  const expectedToday = activeEmployees.filter((e) => !e.dateOfJoining || e.dateOfJoining <= addDays(today, 1)).length;

  // Holidays are stored at UTC midnight; attendance at server-local midnight — compare calendar days.
  const ymd = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  const utcYmd = (d: Date) => `${d.getUTCFullYear()}-${d.getUTCMonth() + 1}-${d.getUTCDate()}`;
  const monthHolidays = await Holiday.find({
    date: { $gte: addDays(monthStart, -1), $lte: addDays(today, 1) },
    deletedAt: null,
  }).select('name date');
  const holidayDays = new Map(monthHolidays.map((h) => [utcYmd(h.date), h.name]));
  const holidayToday = holidayDays.get(ymd(today)) ?? null;

  // ---- Today's attendance -------------------------------------------------
  const todayRows = await Attendance.find({ date: today, deletedAt: null });
  let checkedIn = 0;
  let lateToday = 0;
  let onLeaveToday = 0;
  let stillWorking = 0;
  const seen = new Set<string>();
  for (const r of todayRows) {
    if (!nameById.has(String(r.employeeId))) continue;
    seen.add(String(r.employeeId));
    if (r.status === 'Leave') onLeaveToday++;
    else if (r.checkInTime) {
      checkedIn++;
      if (!r.checkOutTime) stillWorking++;
    }
    if (r.isLate || r.status === 'Late') lateToday++;
  }
  const isSunday = today.getDay() === 0;
  const notCheckedIn = isSunday || holidayToday ? 0 : Math.max(0, expectedToday - checkedIn - onLeaveToday);

  // ---- This month's attendance -------------------------------------------
  // Working days so far: Mon–Sat that aren't holidays, up to and including today.
  let workingDays = 0;
  for (let d = new Date(monthStart); d <= today; d = addDays(d, 1)) {
    if (d.getDay() !== 0 && !holidayDays.has(ymd(d))) workingDays++;
  }
  const monthRows = await Attendance.find({
    employeeId: { $in: activeIds },
    date: { $gte: monthStart, $lte: today },
    deletedAt: null,
  }).select('status checkInTime isLate');
  const month = { workingDays, attended: 0, present: 0, late: 0, halfDay: 0, absent: 0, leave: 0, expected: 0, rate: 0 };
  for (const r of monthRows) {
    if (r.status === 'Leave') month.leave++;
    else if (r.status === 'Absent') month.absent++;
    else if (r.status === 'Half-Day') month.halfDay++;
    else if (r.checkInTime) month.present++;
    if (r.checkInTime && r.status !== 'Leave') month.attended++;
    if (r.isLate || r.status === 'Late') month.late++;
  }
  // Person-days expected: each working day since the later of month start and joining date.
  for (const e of activeEmployees) {
    const from = e.dateOfJoining && e.dateOfJoining > monthStart ? startOfDay(e.dateOfJoining) : monthStart;
    for (let d = new Date(from); d <= today; d = addDays(d, 1)) {
      if (d.getDay() !== 0 && !holidayDays.has(ymd(d))) month.expected++;
    }
  }
  const expectedAtWork = Math.max(0, month.expected - month.leave);
  month.rate = expectedAtWork ? Math.min(100, Math.round((month.attended / expectedAtWork) * 100)) : 0;

  // ---- Needs action -------------------------------------------------------
  const [pendingLeaveDocs, pendingLeaveCount, pendingLogins, leaveTypes] = await Promise.all([
    LeaveRequest.find({ status: 'Pending', deletedAt: null }).sort({ createdAt: 1 }).limit(6),
    LeaveRequest.countDocuments({ status: 'Pending', deletedAt: null }),
    LoginApproval.countDocuments({ status: 'pending', expiresAt: { $gt: new Date() } }),
    LeaveType.find({}).select('name'),
  ]);
  const typeName = new Map(leaveTypes.map((t) => [String(t._id), t.name]));

  // ---- Who's away this week ----------------------------------------------
  const awayDocs = await LeaveRequest.find({
    status: 'Approved',
    fromDate: { $lte: weekEnd },
    toDate: { $gte: today },
    deletedAt: null,
  }).sort({ fromDate: 1 });

  // ---- Lateness this month -----------------------------------------------
  const lateAgg = await Attendance.aggregate<{ _id: Types.ObjectId; count: number }>([
    {
      $match: {
        employeeId: { $in: activeIds },
        $or: [{ isLate: true }, { status: 'Late' }],
        date: { $gte: monthStart, $lte: today },
        deletedAt: null,
      },
    },
    { $group: { _id: '$employeeId', count: { $sum: 1 } } },
    { $sort: { count: -1 } },
    { $limit: 5 },
  ]);

  // ---- Recruitment --------------------------------------------------------
  const [candidateAgg, upcomingInterviews] = await Promise.all([
    CandidateModel.aggregate<{ _id: string; count: number }>([
      { $match: { deletedAt: null } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
    CandidateModel.find({ interviewDate: { $gte: new Date(), $lte: weekEnd }, deletedAt: null })
      .sort({ interviewDate: 1 })
      .limit(5)
      .select('name position interviewDate status'),
  ]);
  const pipeline = Object.fromEntries(CANDIDATE_STATUSES.map((s) => [s, 0])) as Record<string, number>;
  candidateAgg.forEach((c) => (pipeline[c._id] = c.count));

  // ---- People -------------------------------------------------------------
  const byDepartment: Record<string, number> = {};
  const newJoiners: { name: string; department: string | null; date: string }[] = [];
  const birthdays: { name: string; date: string }[] = [];
  // Same rule the employees service uses (hasHrFields). Worked out live: the stored
  // isProfileComplete flag is only refreshed on some saves and goes stale.
  const incomplete: { id: string; name: string; missing: string[] }[] = [];
  const onNotice: { id: string; name: string; department: string | null; exitDate: string | null }[] = [];
  let joinedThisMonth = 0;

  for (const e of activeEmployees) {
    const dept = e.department ?? 'Unassigned';
    byDepartment[dept] = (byDepartment[dept] ?? 0) + 1;
    const missing = [
      !e.designation && 'designation',
      !e.dateOfJoining && 'joining date',
      !e.mobile && 'mobile',
    ].filter(Boolean) as string[];
    if (missing.length) incomplete.push({ id: String(e._id), name: e.fullName, missing });
    if (e.status === 'On Notice') {
      onNotice.push({ id: String(e._id), name: e.fullName, department: e.department ?? null, exitDate: iso(e.dateOfExit) });
    }
    if (e.dateOfJoining && e.dateOfJoining >= monthStart && e.dateOfJoining <= addDays(today, 1)) joinedThisMonth++;
    if (e.dateOfJoining && e.dateOfJoining >= addDays(today, -30) && e.dateOfJoining <= weekEnd) {
      newJoiners.push({ name: e.fullName, department: e.department ?? null, date: e.dateOfJoining.toISOString() });
    }
    if (e.dateOfBirth) {
      // This year's birthday — within the next 7 days?
      const b = new Date(today.getFullYear(), e.dateOfBirth.getMonth(), e.dateOfBirth.getDate());
      if (b < today) b.setFullYear(b.getFullYear() + 1);
      if (b <= weekEnd) birthdays.push({ name: e.fullName, date: b.toISOString() });
    }
  }
  birthdays.sort((a, b) => a.date.localeCompare(b.date));
  newJoiners.sort((a, b) => b.date.localeCompare(a.date));
  onNotice.sort((a, b) => (a.exitDate ?? '9').localeCompare(b.exitDate ?? '9'));

  const leftThisMonth = await Employee.countDocuments({
    status: { $in: ['Inactive', 'Resigned'] },
    dateOfExit: { $gte: monthStart, $lte: addDays(today, 1) },
  });

  // ---- Payroll ------------------------------------------------------------
  // The latest salary month that has slips; before any exist, last month (the one due to be paid).
  const latestSlip = await Payroll.findOne({ deletedAt: null }).sort({ salaryYear: -1, salaryMonth: -1 }).select('salaryMonth salaryYear');
  const lastMonth = addDays(monthStart, -1);
  const payMonth = latestSlip?.salaryMonth ?? lastMonth.getMonth() + 1;
  const payYear = latestSlip?.salaryYear ?? lastMonth.getFullYear();
  const slips = await Payroll.find({ salaryMonth: payMonth, salaryYear: payYear, deletedAt: null }).select(
    'employeeId status reviewStatus netPayable',
  );
  const payroll = {
    month: payMonth,
    year: payYear,
    slips: 0,
    needsReview: 0,
    awaitingPayment: 0,
    paid: 0,
    failed: 0,
    netTotal: 0,
    paidTotal: 0,
    withoutSlip: 0,
  };
  const withSlip = new Set<string>();
  for (const s of slips) {
    if (s.status === 'Cancelled') continue;
    withSlip.add(String(s.employeeId));
    payroll.slips++;
    payroll.netTotal += s.netPayable ?? 0;
    if (s.status === 'Paid') {
      payroll.paid++;
      payroll.paidTotal += s.netPayable ?? 0;
    } else if (s.status === 'Failed') payroll.failed++;
    else if (s.reviewStatus === 'needs_review') payroll.needsReview++;
    else payroll.awaitingPayment++;
  }
  // Active people who had joined by the end of that salary month but have no slip yet.
  const payMonthEnd = new Date(payYear, payMonth, 0);
  payroll.withoutSlip = activeEmployees.filter(
    (e) => !withSlip.has(String(e._id)) && (!e.dateOfJoining || e.dateOfJoining <= payMonthEnd),
  ).length;

  // ---- Probation ----------------------------------------------------------
  // Everyone on probation, soonest end first; the panel highlights the next 30 days and overdue ones.
  const onProbation = await Employee.find({ onProbation: true, status: { $ne: 'Inactive' }, deletedAt: null })
    .sort({ probationEndDate: 1 })
    .select('fullName department designation probationEndDate probationMonths');
  const probationSoonCutoff = addDays(today, 30);
  const probationEnding = onProbation
    .filter((e) => e.probationEndDate && e.probationEndDate <= probationSoonCutoff)
    .map((e) => ({
      id: String(e._id),
      name: e.fullName,
      department: e.department ?? null,
      endDate: e.probationEndDate!.toISOString(),
      daysLeft: Math.round((startOfDay(e.probationEndDate!).getTime() - today.getTime()) / 86_400_000),
    }));

  // ---- Interns (same idea: everyone, soonest end first) -------------------
  const interns = await Employee.find({ onInternship: true, status: { $ne: 'Inactive' }, deletedAt: null })
    .sort({ internshipEndDate: 1 })
    .select('fullName department designation internshipEndDate internshipMonths');
  const internsEnding = interns
    .filter((e) => e.internshipEndDate && e.internshipEndDate <= probationSoonCutoff)
    .map((e) => ({
      id: String(e._id),
      name: e.fullName,
      department: e.department ?? null,
      endDate: e.internshipEndDate!.toISOString(),
      daysLeft: Math.round((startOfDay(e.internshipEndDate!).getTime() - today.getTime()) / 86_400_000),
    }));

  return {
    probation: {
      total: onProbation.length,
      endingSoon: probationEnding,
    },
    internship: {
      total: interns.length,
      endingSoon: internsEnding,
    },
    today: {
      date: today.toISOString(),
      isSunday,
      total,
      checkedIn,
      late: lateToday,
      onLeave: onLeaveToday,
      notCheckedIn,
      stillWorking,
      holiday: holidayToday,
    },
    month,
    payroll,
    actions: {
      pendingLeaves: pendingLeaveCount,
      pendingLogins,
      incompleteProfiles: incomplete.length,
      incomplete: incomplete.slice(0, 6),
      leaveRequests: pendingLeaveDocs.map((l) => ({
        id: String(l._id),
        employeeName: nameById.get(String(l.employeeId)) ?? 'Employee',
        type: typeName.get(String(l.leaveTypeId)) ?? 'Leave',
        fromDate: l.fromDate.toISOString(),
        toDate: l.toDate.toISOString(),
        days: l.days,
        requestedAt: iso((l as unknown as { createdAt?: Date }).createdAt),
      })),
    },
    awayThisWeek: awayDocs.map((l) => ({
      employeeName: nameById.get(String(l.employeeId)) ?? 'Employee',
      type: typeName.get(String(l.leaveTypeId)) ?? 'Leave',
      fromDate: l.fromDate.toISOString(),
      toDate: l.toDate.toISOString(),
    })),
    lateThisMonth: lateAgg.map((r) => ({ employeeName: nameById.get(String(r._id)) ?? 'Employee', count: r.count })),
    recruitment: {
      pipeline,
      upcomingInterviews: upcomingInterviews.map((c) => ({
        name: c.name,
        position: c.position,
        date: c.interviewDate.toISOString(),
        status: c.status,
      })),
    },
    people: {
      byDepartment: Object.entries(byDepartment)
        .map(([department, count]) => ({ department, count }))
        .sort((a, b) => b.count - a.count),
      newJoiners: newJoiners.slice(0, 5),
      joinedThisMonth,
      leftThisMonth,
      onNotice,
      birthdays: birthdays.slice(0, 5),
    },
    holidays: await upcomingHolidays(),
  };
}

// ---------------------------------------------------------------------------
// Operations desk
// ---------------------------------------------------------------------------

/** Campaign status groups, as the Campaigns pages show them (frontend campaigns/status.ts). */
const CAMPAIGN_GROUPS = {
  inProgress: [CampaignStatus.DRAFT, CampaignStatus.APPROVED, CampaignStatus.IN_PROGRESS, CampaignStatus.IN_PROGRESS_UI],
  live: [CampaignStatus.CAMPAIGN_LIVE],
  ended: [CampaignStatus.CAMPAIGN_END, CampaignStatus.COMPLETE, CampaignStatus.COMPLETED],
  rejected: [CampaignStatus.REJECTED, CampaignStatus.CANCELLED],
};
const OPEN_CAMPAIGN = [...CAMPAIGN_GROUPS.inProgress, ...CAMPAIGN_GROUPS.live];

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Operations desk for Operations Executives / Managers (and Admin / GM).
 * Campaigns, purchase orders and vendors are company-wide (ops see those pages in full);
 * ATRs and Proof of Work follow the ATR page's scope: an executive sees their own,
 * an Operations Manager themselves + direct reports, Admin / GM everyone.
 */
export async function getOpsDashboard(ctx?: RequestContext) {
  const today = startOfDay();
  const tomorrow = addDays(today, 1);
  const weekEnd = addDays(today, 7);
  const monthStart = startOfMonth();
  const viewer: AtrViewer | undefined = ctx ? { id: ctx.user.id, name: ctx.user.name, role: ctx.user.role } : undefined;

  // ---- Campaigns ----------------------------------------------------------
  const campaignFields = 'campaignCode name city clientName startDate endDate status contractedValue mediaType';
  const [statusCounts, starting, ending, recentCampaigns, liveValue] = await Promise.all([
    Campaign.aggregate<{ _id: string; n: number }>([
      { $match: { deletedAt: null } },
      { $group: { _id: '$status', n: { $sum: 1 } } },
    ]),
    Campaign.find({ status: { $in: OPEN_CAMPAIGN }, startDate: { $gte: today, $lte: weekEnd }, deletedAt: null })
      .sort({ startDate: 1 })
      .limit(6)
      .select(campaignFields),
    Campaign.find({ status: { $in: OPEN_CAMPAIGN }, endDate: { $gte: today, $lte: weekEnd }, deletedAt: null })
      .sort({ endDate: 1 })
      .limit(6)
      .select(campaignFields),
    Campaign.find({ deletedAt: null }).sort({ updatedAt: -1 }).limit(6).select(campaignFields),
    Campaign.aggregate<{ _id: null; v: number }>([
      { $match: { deletedAt: null, status: { $in: CAMPAIGN_GROUPS.live } } },
      { $group: { _id: null, v: { $sum: '$contractedValue' } } },
    ]),
  ]);
  const countIn = (statuses: string[]) =>
    statusCounts.filter((s) => statuses.includes(s._id)).reduce((a, s) => a + s.n, 0);

  // ---- Tasks & proofs (field work) ----------------------------------------
  const openTask: Record<string, unknown> = { status: { $ne: 'Completed' }, deletedAt: null };
  const [openTasks, overdueTasks, dueToday, unassigned, urgentTasks, tasksByType] = await Promise.all([
    Task.countDocuments(openTask),
    Task.countDocuments({ ...openTask, deadline: { $lt: today } }),
    Task.countDocuments({ ...openTask, deadline: { $gte: today, $lt: tomorrow } }),
    Task.countDocuments({ ...openTask, assignedTo: null }),
    Task.find({ ...openTask, deadline: { $lt: addDays(today, 3) } })
      .sort({ deadline: 1 })
      .limit(8)
      .populate('assignedTo', 'fullName')
      .populate('campaignId', 'name campaignCode')
      .select('title type deadline status assignedTo campaignId proofRequired'),
    Task.aggregate<{ _id: string; count: number }>([
      { $match: { status: { $ne: 'Completed' }, deletedAt: null } },
      { $group: { _id: '$type', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]),
  ]);
  const [pendingProofs, rejectedProofs] = await Promise.all([
    Proof.countDocuments({ status: 'Pending', deletedAt: null }),
    Proof.countDocuments({ status: 'Rejected', deletedAt: null, updatedAt: { $gte: addDays(today, -7) } }),
  ]);

  // ---- ATRs & Proof of Work (scoped like the ATR page) ----------------------
  const ids = viewer ? await visibleCreatorIds(viewer) : null;
  const idObjects = ids?.filter((id) => mongoose.Types.ObjectId.isValid(id)).map((id) => new mongoose.Types.ObjectId(id));
  const scope: 'all' | 'team' | 'own' = ids === null ? 'all' : ids.length > 1 || viewer?.role === 'ops_manager' ? 'team' : 'own';
  // Older ATRs saved without a creator stay visible, as on the ATR page.
  const atrScope: Record<string, unknown> = idObjects ? { $or: [{ createdBy: { $in: idObjects } }, { createdBy: null }] } : {};
  const powScope: Record<string, unknown> = idObjects ? { createdBy: { $in: idObjects } } : {};
  const atrBase = { deletedAt: null, ...atrScope };
  const powBase = { deletedAt: null, ...powScope };

  const [atrTotal, atrToday, atrMonth, atrByAvailability, recentAtrs, powTotal, powMonth, recentPows] = await Promise.all([
    Site.countDocuments(atrBase),
    Site.countDocuments({ ...atrBase, createdAt: { $gte: today } }),
    Site.countDocuments({ ...atrBase, createdAt: { $gte: monthStart } }),
    Site.aggregate<{ _id: string | null; n: number }>([
      { $match: atrBase },
      { $group: { _id: '$availability', n: { $sum: 1 } } },
      { $sort: { n: -1 } },
    ]),
    Site.find(atrBase)
      .sort({ createdAt: -1 })
      .limit(6)
      .select('atrNo clientName city location mediaType availability vendorName createdByName createdAt')
      .lean(),
    PowAtr.countDocuments(powBase),
    PowAtr.countDocuments({ ...powBase, createdAt: { $gte: monthStart } }),
    PowAtr.find(powBase).sort({ createdAt: -1 }).limit(5).select('powNo clientName city salesPersonName createdByName createdAt').lean(),
  ]);

  // ---- Team (Operations Manager / Admin / GM) --------------------------------
  let team: Array<{ userId: string; name: string; role: string; atrsThisMonth: number; atrsToday: number; vendorsThisMonth: number; lastAtrAt: string | null }> = [];
  if (viewer && scope !== 'own') {
    const ymd = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const res = await getAtrTeam(viewer, { from: ymd(monthStart), to: ymd(today) });
    team = res.rows
      .map((r) => ({
        userId: r.userId,
        name: r.name,
        role: r.role,
        atrsThisMonth: r.atrs,
        atrsToday: r.todayAtrs,
        vendorsThisMonth: r.vendors,
        lastAtrAt: iso(r.lastAtrAt),
      }))
      .sort((a, b) => b.atrsThisMonth - a.atrsThisMonth)
      .slice(0, 10);
  }

  // ---- Purchase orders / purchase invoices (rupees) -------------------------
  const orders = await PurchaseOrder.find({ deletedAt: null, status: { $ne: 'Cancelled' } })
    .select('poNumber purchaseInvoiceNumber documentType status vendorName totalAmount poDate createdAt')
    .sort({ createdAt: -1 })
    .limit(2000)
    .lean();
  const paid = orders.length
    ? await PaymentOut.aggregate<{ _id: mongoose.Types.ObjectId; paise: number }>([
        { $match: { poId: { $in: orders.map((o) => o._id) }, deletedAt: null } },
        { $group: { _id: '$poId', paise: { $sum: '$amount' } } },
      ])
    : [];
  const paidBy = new Map(paid.map((p) => [String(p._id), round2(p.paise / 100)]));
  const withBalance = orders.map((o) => {
    const total = o.totalAmount || 0;
    const paidAmt = paidBy.get(String(o._id)) ?? 0;
    return { o, total, paidAmt, balance: round2(Math.max(0, total - paidAmt)) };
  });
  const pos = withBalance.filter((x) => x.o.documentType !== 'purchase_invoice');
  const pis = withBalance.filter((x) => x.o.documentType === 'purchase_invoice');
  const sum = (xs: typeof withBalance, k: 'total' | 'balance') => round2(xs.reduce((a, x) => a + x[k], 0));

  // ---- Vendors ---------------------------------------------------------------
  const [vendorTotal, vendorsMonth] = await Promise.all([
    Vendor.countDocuments({ deletedAt: null }),
    Vendor.countDocuments({ deletedAt: null, createdAt: { $gte: monthStart } }),
  ]);

  const mapCampaign = (c: InstanceType<typeof Campaign>) => ({
    id: String(c._id),
    code: c.campaignCode,
    name: c.name,
    city: c.city,
    clientName: (c as unknown as { clientName?: string }).clientName ?? null,
    startDate: iso(c.startDate),
    endDate: iso(c.endDate),
    status: c.status,
    /** Rupees. */
    value: round2((c.contractedValue || 0) / 100),
  });

  return {
    scope,
    campaigns: {
      total: statusCounts.reduce((a, s) => a + s.n, 0),
      live: countIn(CAMPAIGN_GROUPS.live),
      inProgress: countIn(CAMPAIGN_GROUPS.inProgress),
      ended: countIn(CAMPAIGN_GROUPS.ended),
      rejected: countIn(CAMPAIGN_GROUPS.rejected),
      /** Rupees: contracted value of live campaigns. */
      liveValue: round2((liveValue[0]?.v ?? 0) / 100),
      startingThisWeek: starting.map(mapCampaign),
      endingThisWeek: ending.map(mapCampaign),
      recent: recentCampaigns.map(mapCampaign),
    },
    tasks: {
      open: openTasks,
      overdue: overdueTasks,
      dueToday,
      unassigned,
      byType: tasksByType.map((t) => ({ type: t._id, count: t.count })),
      urgent: urgentTasks.map((t) => {
        const assignee = t.assignedTo as unknown as { fullName?: string } | null;
        const campaign = t.campaignId as unknown as { name?: string; campaignCode?: string } | null;
        return {
          id: String(t._id),
          title: t.title,
          type: t.type,
          status: t.status,
          deadline: t.deadline.toISOString(),
          assignee: assignee?.fullName ?? null,
          campaign: campaign?.name ?? campaign?.campaignCode ?? null,
          proofRequired: Boolean(t.proofRequired),
        };
      }),
    },
    proofs: { pendingReview: pendingProofs, rejectedThisWeek: rejectedProofs },
    atrs: {
      total: atrTotal,
      today: atrToday,
      thisMonth: atrMonth,
      byAvailability: atrByAvailability.map((a) => ({ status: a._id || 'Not set', count: a.n })),
      recent: recentAtrs.map((a) => ({
        id: String(a._id),
        atrNo: a.atrNo,
        clientName: a.clientName || null,
        city: a.city || null,
        location: a.location || null,
        mediaType: a.mediaType || null,
        availability: a.availability || null,
        vendorName: a.vendorName || null,
        createdByName: a.createdByName || null,
        createdAt: iso(a.createdAt),
      })),
    },
    pow: {
      total: powTotal,
      thisMonth: powMonth,
      recent: recentPows.map((p) => ({
        id: String(p._id),
        powNo: p.powNo,
        clientName: p.clientName || null,
        city: p.city || null,
        salesPersonName: p.salesPersonName || null,
        createdByName: p.createdByName || null,
        createdAt: iso(p.createdAt),
      })),
    },
    team,
    purchaseOrders: {
      openPOs: pos.length,
      poValue: sum(pos, 'total'),
      poBalance: sum(pos, 'balance'),
      purchaseInvoices: pis.length,
      piValue: sum(pis, 'total'),
      piBalance: sum(pis, 'balance'),
      recent: withBalance.slice(0, 5).map((x) => ({
        id: String(x.o._id),
        number:
          x.o.documentType === 'purchase_invoice' ? x.o.purchaseInvoiceNumber || x.o.poNumber : x.o.poNumber,
        type: x.o.documentType === 'purchase_invoice' ? 'purchase_invoice' : 'purchase_order',
        vendorName: x.o.vendorName || null,
        status: x.o.status,
        total: x.total,
        balance: x.balance,
        date: iso(x.o.poDate ?? x.o.createdAt),
      })),
    },
    vendors: { total: vendorTotal, addedThisMonth: vendorsMonth },
  };
}
