import { Types } from 'mongoose';
import { formattedSequence } from '../../core/db/sequence.js';
import { NotFoundError, ConflictError, ValidationError } from '../../core/errors/index.js';
import { formatPaise, renderPdf } from '../../core/pdf/index.js';
import { getCompanyBrand } from '../settings/company-profile.js';
import { Employee, type IEmployee } from '../employees/employees.model.js';
import { AuthUser } from '../../core/auth/auth-model.js';
import { SalaryStructure, type ISalaryStructure } from './salary.model.js';
import {
  Payroll,
  type IPayroll,
  type IPayrollAttendance,
  type SalaryPaymentMethod,
  PAYROLL_STATUSES,
} from './payroll.model.js';
import type {
  UpsertSalaryInput,
  GeneratePayrollInput,
  ProcessPaymentInput,
  ListPayrollQuery,
  ReviewPayrollInput,
} from './payroll.validator.js';
import Attendance from '../HR/models/attendance.model.js';
import Holiday from '../HR/models/holiday.model.js';
import { LeaveRequest } from '../HR/models/leave.model.js';
import {
  computeSlip,
  needsReview,
  statutoryOnFull,
  summarizeAttendance,
  type SlipAdjustments,
  type SlipStructure,
} from './payroll-calc.js';

/** YYYY-MM-DD in IST — attendance, leave and holidays are all keyed by business date. */
function businessDate(d: Date | string): string {
  const dt = typeof d === 'string' ? new Date(d) : d;
  return dt.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

/**
 * Counts one employee's attendance for a salary month: present, half days, late
 * arrivals (with total minutes), absent, paid / unpaid leave, holidays.
 */
export async function loadAttendanceSummary(
  employee: Pick<IEmployee, '_id' | 'dateOfJoining' | 'dateOfExit'>,
  year: number,
  month: number,
): Promise<IPayrollAttendance> {
  // A day either side so records saved around midnight UTC/IST are all caught; filtered by business date below.
  const from = new Date(Date.UTC(year, month - 1, 0));
  const to = new Date(Date.UTC(year, month, 1, 23, 59, 59, 999));
  const prefix = `${year}-${String(month).padStart(2, '0')}-`;

  const [records, holidays, leaves] = await Promise.all([
    Attendance.find({ employeeId: employee._id, date: { $gte: from, $lte: to }, deletedAt: null }).select(
      'date status isLate lateMinutes',
    ),
    Holiday.find({ date: { $gte: from, $lte: to }, deletedAt: null }).select('date'),
    LeaveRequest.find({
      employeeId: employee._id,
      status: 'Approved',
      fromDate: { $lte: to },
      toDate: { $gte: from },
      deletedAt: null,
    }).select('fromDate toDate outsideQuota'),
  ]);

  const paidLeaveDates = new Set<string>();
  const unpaidLeaveDates = new Set<string>();
  for (const l of leaves) {
    for (let d = new Date(l.fromDate); d <= l.toDate; d = new Date(d.getTime() + 86_400_000)) {
      const key = businessDate(d);
      if (!key.startsWith(prefix)) continue;
      (l.outsideQuota ? unpaidLeaveDates : paidLeaveDates).add(key);
    }
  }

  return summarizeAttendance({
    year,
    month,
    today: businessDate(new Date()),
    records: records
      .map((r) => ({
        date: businessDate(r.date),
        status: r.status,
        isLate: r.isLate,
        lateMinutes: r.lateMinutes,
      }))
      .filter((r) => r.date.startsWith(prefix)),
    holidayDates: new Set(holidays.map((h) => businessDate(h.date)).filter((d) => d.startsWith(prefix))),
    paidLeaveDates,
    unpaidLeaveDates,
    joinDate: employee.dateOfJoining ? businessDate(employee.dateOfJoining) : null,
    exitDate: employee.dateOfExit ? businessDate(employee.dateOfExit) : null,
  });
}

function slipStructureOf(snapshot: IPayroll['salaryStructureSnapshot']): SlipStructure {
  return {
    monthlySalary: snapshot.grossSalary,
    pfEnabled: Boolean(snapshot.pfEnabled),
    pfPercent: snapshot.pfPercent ?? 0,
    esiEnabled: Boolean(snapshot.esiEnabled),
    esiPercent: snapshot.esiPercent ?? 0,
  };
}

/**
 * Intern slip: the amount HR entered is paid as-is — no tax regime, PF / ESI or
 * attendance deductions. Until HR enters it the net payable is 0.
 */
function applyInternAmount(payroll: IPayroll): void {
  const amount = Math.max(0, Math.round(payroll.internAmount ?? 0));
  payroll.breakdown = {
    perDayRate: 0,
    absentDaysCounted: 0,
    absentDeduction: 0,
    notEmployedDeduction: 0,
    halfDaysCounted: 0,
    halfDayDeduction: 0,
    lateDaysCounted: 0,
    lateMinutesCounted: 0,
    lateDeduction: 0,
    earnedSalary: amount,
    pfAmount: 0,
    esiAmount: 0,
  };
  payroll.grossSalary = amount;
  payroll.deductions = 0;
  payroll.netPayable = amount;
}

/** Writes a computed breakdown onto a payroll record. */
function applyBreakdown(payroll: IPayroll, adj: SlipAdjustments): void {
  if (payroll.isIntern) {
    applyInternAmount(payroll);
    return;
  }
  const attendance = payroll.attendance!;
  const b = computeSlip(slipStructureOf(payroll.salaryStructureSnapshot), attendance, adj);
  payroll.breakdown = {
    perDayRate: b.perDayRate,
    absentDaysCounted: b.absentDaysCounted,
    absentDeduction: b.absentDeduction,
    notEmployedDeduction: b.notEmployedDeduction,
    halfDaysCounted: b.halfDaysCounted,
    halfDayDeduction: b.halfDayDeduction,
    lateDaysCounted: b.lateDaysCounted,
    lateMinutesCounted: b.lateMinutesCounted,
    lateDeduction: b.lateDeduction,
    earnedSalary: b.earnedSalary,
    pfAmount: b.pfAmount,
    esiAmount: b.esiAmount,
  };
  payroll.grossSalary = payroll.salaryStructureSnapshot.grossSalary;
  payroll.deductions = b.totalDeductions;
  payroll.netPayable = b.netPayable;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export class PayrollService {
  /**
   * Authoritatively resolves an employee record by either:
   * 1. MongoDB Employee _id
   * 2. User ID (Employee.userId)
   * 3. Employee Code (Employee.employeeCode, e.g. "MO-EMP-0019")
   */
  static async resolveEmployee(identifier: string): Promise<IEmployee | null> {
    if (!identifier || typeof identifier !== 'string') return null;
    const trimmed = identifier.trim();
    if (!trimmed || trimmed === 'undefined' || trimmed === 'null') return null;

    try {
      const byId = await Employee.findById(trimmed);
      if (byId) return byId;
    } catch {
      // Ignored if trimmed is not a valid ObjectId
    }

    try {
      const byUser = await Employee.findOne({ userId: trimmed, deletedAt: null });
      if (byUser) return byUser;
    } catch {
      // Ignored if trimmed is not a valid ObjectId
    }

    try {
      const byCode = await Employee.findOne({
        employeeCode: { $regex: new RegExp(`^${trimmed}$`, 'i') },
        deletedAt: null,
      });
      if (byCode) return byCode;
    } catch {
      // Ignored
    }

    return null;
  }

  /**
   * Authoritatively resolves a payroll record by either:
   * 1. MongoDB Payroll _id
   * 2. Payslip Number (payslipNumber, e.g. "PS-2026-10-001")
   */
  static async resolvePayroll(identifier: string): Promise<IPayroll | null> {
    if (!identifier || typeof identifier !== 'string') return null;
    const trimmed = identifier.trim();
    if (!trimmed || trimmed === 'undefined' || trimmed === 'null') return null;

    try {
      const byId = await Payroll.findById(trimmed).populate('employeeId');
      if (byId) return byId;
    } catch {
      // Ignored if trimmed is not a valid ObjectId
    }

    try {
      const byNumber = await Payroll.findOne({
        payslipNumber: { $regex: new RegExp(`^${trimmed}$`, 'i') },
      }).populate('employeeId');
      if (byNumber) return byNumber;
    } catch {
      // Ignored
    }

    return null;
  }

  /**
   * Retrieves salary structure for an employee along with employee master info.
   */
  static async getEmployeeSalary(employeeId: string): Promise<{
    employee: IEmployee;
    salary: ISalaryStructure | null;
  }> {
    const employee = await PayrollService.resolveEmployee(employeeId);
    if (!employee) {
      throw new NotFoundError('Employee not found');
    }

    const salary = await SalaryStructure.findOne({ employeeId: employee._id });
    return { employee, salary };
  }

  /**
   * Lists all employees with their configured salary structures.
   */
  static async listAllEmployeeSalaries(params: {
    search?: string;
    department?: string;
  } = {}): Promise<Array<{
    employee: IEmployee;
    salary: ISalaryStructure | null;
  }>> {
    const filter: Record<string, unknown> = { status: { $in: ['Active', 'On Notice'] } };
    if (params.department && params.department !== 'all') {
      filter.department = params.department;
    }
    if (params.search?.trim()) {
      const q = params.search.trim();
      filter.$or = [
        { fullName: { $regex: q, $options: 'i' } },
        { employeeCode: { $regex: q, $options: 'i' } },
      ];
    }
    const employees = await Employee.find(filter).sort({ fullName: 1 });
    const employeeIds = employees.map((e) => e._id);
    const structures = await SalaryStructure.find({ employeeId: { $in: employeeIds } });
    const structureMap = new Map<string, ISalaryStructure>();
    for (const s of structures) {
      structureMap.set(String(s.employeeId), s);
    }
    return employees.map((emp) => {
      const empObj = emp.toObject ? emp.toObject() : emp;
      return {
        employee: {
          ...empObj,
          id: String(emp._id),
          _id: String(emp._id),
        } as unknown as IEmployee,
        salary: structureMap.get(String(emp._id)) || null,
      };
    });
  }

  /**
   * Creates or updates the salary structure for an employee.
   * If an existing salary structure is changed, preserves history.
   */
  static async upsertEmployeeSalary(
    employeeId: string,
    data: UpsertSalaryInput,
    userId?: string,
  ): Promise<ISalaryStructure> {
    const employee = await PayrollService.resolveEmployee(employeeId);
    if (!employee) {
      throw new NotFoundError('Employee not found');
    }

    const basicSalary = Math.round(Number(data.basicSalary));
    const hra = Math.round(Number(data.hra || 0));
    const conveyance = Math.round(Number(data.conveyance || 0));
    const otherAllowances = Math.round(Number(data.otherAllowances || 0));
    const bonus = 0;
    const grossSalary = basicSalary + hra + conveyance + otherAllowances;
    if (grossSalary !== Math.round(Number(data.monthlySalary))) {
      throw new ValidationError('Basic + HRA + Travel Allowance + Other Allowances must add up to the monthly salary');
    }

    const pfEnabled = Boolean(data.pfEnabled);
    const pfPercent = pfEnabled ? Number(data.pfPercent || 0) : 0;
    const esiEnabled = Boolean(data.esiEnabled);
    const esiPercent = esiEnabled ? Number(data.esiPercent || 0) : 0;
    // PF / ESI on the full salary — what they take home with full attendance.
    const statutory = statutoryOnFull({ monthlySalary: grossSalary, pfEnabled, pfPercent, esiEnabled, esiPercent });
    const deductions = statutory.pfAmount + statutory.esiAmount;
    const netSalary = statutory.net;

    let updaterName: string | undefined;
    if (userId) {
      const u = await AuthUser.findById(userId).select('name');
      updaterName = u?.name;
    }

    // Keep employee annual CTC in sync with monthly gross salary * 12
    employee.annualCtc = grossSalary * 12;
    await employee.save();

    const existing = await SalaryStructure.findOne({ employeeId: employee._id });

    if (!existing) {
      // Create new salary structure (no previous history to record)
      return SalaryStructure.create({
        employeeId: employee._id,
        effectiveFrom: data.effectiveFrom || new Date(),
        basicSalary,
        hra,
        conveyance,
        otherAllowances,
        bonus,
        grossSalary,
        deductions,
        netSalary,
        pfEnabled,
        pfPercent,
        esiEnabled,
        esiPercent,
        notes: data.notes?.trim() || '',
        updatedBy: userId ? new Types.ObjectId(userId) : null,
        history: [],
      });
    }

    // Check if any financial amount or effective date actually changed
    const hasChanged =
      existing.basicSalary !== basicSalary ||
      existing.hra !== hra ||
      existing.conveyance !== conveyance ||
      existing.otherAllowances !== otherAllowances ||
      existing.bonus !== bonus ||
      existing.deductions !== deductions ||
      Boolean(existing.pfEnabled) !== pfEnabled ||
      (existing.pfPercent ?? 0) !== pfPercent ||
      Boolean(existing.esiEnabled) !== esiEnabled ||
      (existing.esiPercent ?? 0) !== esiPercent ||
      (data.effectiveFrom &&
        new Date(existing.effectiveFrom).getTime() !== new Date(data.effectiveFrom).getTime());

    if (hasChanged) {
      // Archive current structure to history
      existing.history.push({
        effectiveFrom: existing.effectiveFrom,
        basicSalary: existing.basicSalary,
        hra: existing.hra,
        conveyance: existing.conveyance,
        otherAllowances: existing.otherAllowances,
        bonus: existing.bonus,
        grossSalary: existing.grossSalary,
        deductions: existing.deductions,
        netSalary: existing.netSalary,
        pfEnabled: existing.pfEnabled,
        pfPercent: existing.pfPercent,
        esiEnabled: existing.esiEnabled,
        esiPercent: existing.esiPercent,
        notes: existing.notes,
        updatedBy: existing.updatedBy,
        updatedByName: updaterName,
        createdAt: new Date(),
      });
    }

    existing.basicSalary = basicSalary;
    existing.hra = hra;
    existing.conveyance = conveyance;
    existing.otherAllowances = otherAllowances;
    existing.bonus = bonus;
    existing.grossSalary = grossSalary;
    existing.deductions = deductions;
    existing.netSalary = netSalary;
    existing.pfEnabled = pfEnabled;
    existing.pfPercent = pfPercent;
    existing.esiEnabled = esiEnabled;
    existing.esiPercent = esiPercent;
    if (data.effectiveFrom) {
      existing.effectiveFrom = data.effectiveFrom;
    }
    if (data.notes !== undefined) {
      existing.notes = data.notes.trim();
    }
    existing.updatedBy = userId ? new Types.ObjectId(userId) : null;

    return existing.save();
  }

  /**
   * Retrieves salary history for an employee.
   */
  static async getSalaryHistory(employeeId: string) {
    const employee = await PayrollService.resolveEmployee(employeeId);
    if (!employee) {
      throw new NotFoundError('Employee not found');
    }
    const salary = await SalaryStructure.findOne({ employeeId: employee._id }).populate(
      'history.updatedBy',
      'name email',
    );
    if (!salary) {
      return [];
    }
    return salary.history;
  }

  /**
   * Lists payroll records with filtering, searching, and pagination.
   */
  static async listPayroll(query: ListPayrollQuery): Promise<{
    items: IPayroll[];
    total: number;
    page: number;
    limit: number;
    pages: number;
    summary: {
      totalGross: number;
      totalDeductions: number;
      totalNet: number;
      paidCount: number;
      pendingCount: number;
    };
  }> {
    const filter: Record<string, unknown> = {};

    if (query.month) {
      filter.salaryMonth = query.month;
    }
    if (query.year) {
      filter.salaryYear = query.year;
    }
    if (query.status) {
      filter.status = query.status;
    }
    if (query.employeeId) {
      const emp = await PayrollService.resolveEmployee(query.employeeId);
      filter.employeeId = emp ? emp._id : new Types.ObjectId();
    }

    // Employee search / department filter
    if (query.search || query.department) {
      const empFilter: Record<string, unknown> = {};
      if (query.department) {
        empFilter.department = query.department;
      }
      if (query.search) {
        const regex = new RegExp(query.search.trim(), 'i');
        empFilter.$or = [{ fullName: regex }, { employeeCode: regex }, { workEmail: regex }];
      }

      const matchingEmployees = await Employee.find(empFilter).select('_id');
      const matchingIds = matchingEmployees.map((e) => e._id);
      filter.employeeId = { $in: matchingIds };
    }

    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 50));
    const skip = (page - 1) * limit;

    const [items, total, allMatching] = await Promise.all([
      Payroll.find(filter)
        .populate(
          'employeeId',
          'fullName employeeCode department designation dateOfJoining workEmail mobile status',
        )
        .sort({ salaryYear: -1, salaryMonth: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit),
      Payroll.countDocuments(filter),
      Payroll.find(filter).select('grossSalary deductions netPayable status'),
    ]);

    let totalGross = 0;
    let totalDeductions = 0;
    let totalNet = 0;
    let paidCount = 0;
    let pendingCount = 0;

    for (const record of allMatching) {
      totalGross += record.grossSalary || 0;
      totalDeductions += record.deductions || 0;
      totalNet += record.netPayable || 0;
      if (record.status === 'Paid') {
        paidCount++;
      } else if (record.status === 'Pending' || record.status === 'Draft' || record.status === 'Processed') {
        pendingCount++;
      }
    }

    const mappedItems = items.map((p) => {
      const pObj = p.toObject ? p.toObject() : p;
      if (pObj.employeeId && typeof pObj.employeeId === 'object') {
        const emp = pObj.employeeId as any;
        emp.id = String(emp._id);
      }
      return {
        ...pObj,
        id: String(p._id),
        _id: String(p._id),
      };
    }) as unknown as IPayroll[];

    return {
      items: mappedItems,
      total,
      page,
      limit,
      pages: Math.ceil(total / limit) || 1,
      summary: {
        totalGross,
        totalDeductions,
        totalNet,
        paidCount,
        pendingCount,
      },
    };
  }

  /**
   * Generates payroll for a given month and year.
   * Prevents duplicates: If a payroll record already exists for an employee in that month/year, it skips it.
   */
  static async generatePayroll(
    input: GeneratePayrollInput,
    userId?: string,
  ): Promise<{
    generated: number;
    skipped: number;
    notConfigured: number;
    needsReview: number;
    periodLabel: string;
  }> {
    const month = input.salaryMonth;
    const year = input.salaryYear;
    const periodLabel = `${MONTH_NAMES[month - 1]} ${year}`;
    const monthStr = String(month).padStart(2, '0');

    const empFilter: Record<string, unknown> = { status: { $in: ['Active', 'On Notice'] } };
    if (input.employeeIds?.length) {
      const resolvedIds = (
        await Promise.all(
          input.employeeIds.map(async (id) => {
            const emp = await PayrollService.resolveEmployee(id);
            return emp ? emp._id : null;
          }),
        )
      ).filter((id): id is Types.ObjectId => Boolean(id));

      empFilter._id = { $in: resolvedIds };
    }

    const employees = await Employee.find(empFilter);
    let generated = 0;
    let skipped = 0;
    let notConfigured = 0;
    let needsReviewCount = 0;

    for (const employee of employees) {
      // 1. Check if payroll record already exists for this employee + month + year
      const existing = await Payroll.findOne({
        employeeId: employee._id,
        salaryMonth: month,
        salaryYear: year,
      });

      if (existing) {
        skipped++;
        continue;
      }

      // 2. Fetch salary structure. Interns get a slip even without one — HR enters the amount on review.
      const isIntern = Boolean(employee.onInternship);
      const salaryStructure = await SalaryStructure.findOne({ employeeId: employee._id });
      if (!salaryStructure && !isIntern) {
        notConfigured++;
        continue;
      }
      const configured = salaryStructure?.grossSalary ?? 0;

      // 3. Generate unique sequential payslip number: e.g. PS-2026-10-001
      const payslipNumber = await formattedSequence(
        `payslip-${year}-${monthStr}`,
        `PS-${year}-${monthStr}`,
        3,
      );

      // 4. Count the month's attendance and work out the slip.
      //    Absent days are deducted automatically; half days and late arrivals wait for HR's review.
      const attendance = await loadAttendanceSummary(employee, year, month);
      // Intern slips always wait for HR to enter the amount.
      const toReview = isIntern || needsReview(attendance);

      const payroll = new Payroll({
        payslipNumber,
        employeeId: employee._id,
        salaryMonth: month,
        salaryYear: year,
        periodLabel,
        salaryStructureSnapshot: salaryStructure
          ? {
              basicSalary: salaryStructure.basicSalary,
              hra: salaryStructure.hra,
              conveyance: salaryStructure.conveyance,
              otherAllowances: salaryStructure.otherAllowances,
              bonus: salaryStructure.bonus,
              grossSalary: salaryStructure.grossSalary,
              deductions: salaryStructure.deductions,
              netSalary: salaryStructure.netSalary,
              // Interns: no PF / ESI, whatever the structure says
              pfEnabled: isIntern ? false : salaryStructure.pfEnabled,
              pfPercent: isIntern ? 0 : salaryStructure.pfPercent,
              esiEnabled: isIntern ? false : salaryStructure.esiEnabled,
              esiPercent: isIntern ? 0 : salaryStructure.esiPercent,
            }
          : { basicSalary: 0, grossSalary: 0, netSalary: 0, pfEnabled: false, esiEnabled: false },
        attendance,
        reviewStatus: toReview ? 'needs_review' : 'ready',
        isIntern,
        internConfiguredAmount: isIntern ? configured : 0,
        internAmount: null,
        grossSalary: isIntern ? 0 : configured,
        deductions: 0,
        netPayable: 0,
        status: 'Pending',
        processedBy: userId ? new Types.ObjectId(userId) : null,
      });
      applyBreakdown(payroll, {});
      await payroll.save();

      generated++;
      if (toReview) needsReviewCount++;
    }

    return {
      generated,
      skipped,
      notConfigured,
      needsReview: needsReviewCount,
      periodLabel,
    };
  }

  /**
   * HR / admin review of a slip: decide how many half days and late arrivals to
   * deduct (and how much), optionally re-read attendance, then recompute PF / ESI
   * and the net payable. Paid slips can't be changed.
   */
  static async reviewPayroll(
    payrollId: string,
    input: ReviewPayrollInput,
    userId?: string,
  ): Promise<IPayroll> {
    const payroll = await PayrollService.resolvePayroll(payrollId);
    if (!payroll) throw new NotFoundError('Payroll record not found');
    if (payroll.status === 'Paid') {
      throw new ConflictError('This salary has already been paid, so the slip can no longer be changed');
    }

    if (input.refreshAttendance || !payroll.attendance) {
      const emp = await Employee.findById(
        (payroll.employeeId as unknown as { _id?: Types.ObjectId })?._id ?? payroll.employeeId,
      ).select('dateOfJoining dateOfExit');
      if (!emp) throw new NotFoundError('Employee not found');
      payroll.attendance = await loadAttendanceSummary(emp, payroll.salaryYear, payroll.salaryMonth);
    }

    // Re-sync only (no decisions sent): start again from the fresh attendance, still awaiting review.
    const { refreshAttendance, reviewNote, internAmount, ...decisions } = input;
    if (
      refreshAttendance &&
      Object.values(decisions).every((v) => v === undefined) &&
      reviewNote === undefined &&
      internAmount === undefined
    ) {
      if (!payroll.isIntern) {
        applyBreakdown(payroll, {});
        payroll.reviewStatus = needsReview(payroll.attendance!) ? 'needs_review' : 'ready';
      }
      // Intern: attendance is for reference only — the amount and review status stay as they are.
      await payroll.save();
      return payroll;
    }

    if (payroll.isIntern) {
      if (internAmount === undefined && payroll.internAmount == null) {
        throw new ValidationError('Enter the amount to pay this intern.');
      }
      if (internAmount !== undefined) payroll.internAmount = internAmount;
    }

    const prev = payroll.breakdown;
    applyBreakdown(payroll, {
      absentDaysCounted: input.absentDaysCounted ?? prev?.absentDaysCounted,
      halfDaysCounted: input.halfDaysCounted ?? prev?.halfDaysCounted,
      halfDayDeduction: input.halfDayDeduction,
      lateDaysCounted: input.lateDaysCounted ?? prev?.lateDaysCounted,
      lateMinutesCounted: input.lateMinutesCounted ?? prev?.lateMinutesCounted,
      lateDeduction: input.lateDeduction ?? prev?.lateDeduction,
    });

    let reviewerName = '';
    if (userId) {
      const u = await AuthUser.findById(userId).select('name');
      reviewerName = u?.name ?? '';
    }
    payroll.reviewStatus = 'reviewed';
    payroll.reviewNote = reviewNote ?? payroll.reviewNote ?? '';
    payroll.reviewedBy = userId ? new Types.ObjectId(userId) : null;
    payroll.reviewedByName = reviewerName;
    payroll.reviewedAt = new Date();

    await payroll.save();
    return payroll;
  }

  /**
   * Processes a salary payment for a payroll record.
   * Strictly enforces: Cash payments have blank transaction reference.
   */
  static async processPayment(
    payrollId: string,
    input: ProcessPaymentInput,
    userId?: string,
  ): Promise<IPayroll> {
    const payroll = await PayrollService.resolvePayroll(payrollId);
    if (!payroll) {
      throw new NotFoundError('Payroll record not found');
    }
    if (payroll.reviewStatus === 'needs_review') {
      throw new ValidationError(
        payroll.isIntern
          ? 'Enter the amount for this intern (Review) and save before paying.'
          : 'This slip has half days or late arrivals to review. Open Edit, set the deductions and save before paying.',
      );
    }

    // Cash rule: transactionReference must remain empty
    let txRef = input.transactionReference?.trim() || '';
    if (input.paymentMethod === 'cash') {
      txRef = '';
    }

    payroll.status = 'Paid';
    payroll.paymentDate = input.paymentDate;
    payroll.paymentMethod = input.paymentMethod;
    payroll.transactionReference = txRef;
    payroll.notes = input.notes?.trim() || '';
    payroll.processedBy = userId ? new Types.ObjectId(userId) : payroll.processedBy;
    payroll.paidAt = new Date();

    return payroll.save();
  }

  /**
   * Fetches single payroll details by ID.
   */
  static async getPayrollById(payrollId: string): Promise<IPayroll> {
    const payroll = await PayrollService.resolvePayroll(payrollId);
    if (!payroll) {
      throw new NotFoundError('Payroll record not found');
    }
    return payroll;
  }

  /**
   * Generates a professional structured PDF payslip matching Media Octus branding.
   */
  static async generatePayslipPdf(payrollId: string): Promise<Buffer> {
    const payroll = await PayrollService.resolvePayroll(payrollId);
    if (!payroll) {
      throw new NotFoundError('Payroll record not found');
    }

    const employee = payroll.employeeId as unknown as IEmployee;
    const snapshot = payroll.salaryStructureSnapshot as any;
    const breakdown = payroll.breakdown ?? null;
    const attendance = payroll.attendance ?? null;
    const period = payroll.periodLabel;
    const brand = await getCompanyBrand();

    const isValidText = (val: unknown): val is string => {
      if (val === null || val === undefined) return false;
      if (typeof val !== 'string') return false;
      const trimmed = val.trim();
      if (!trimmed) return false;
      const lower = trimmed.toLowerCase();
      return !['-', '—', 'n/a', 'na', 'none', 'null', 'undefined'].includes(lower);
    };

    return renderPdf({
      title: 'EMPLOYEE PAYSLIP',
      reference: payroll.payslipNumber,
      customHeader: true,
      build: (doc) => {
        const PAGE_MARGIN = 48;
        const USABLE_WIDTH = doc.page.width - PAGE_MARGIN * 2;
        const CONTENT_BOTTOM_LIMIT = doc.page.height - 60;

        let currentY = PAGE_MARGIN;

        const ensureSpace = (neededHeight: number) => {
          if (currentY + neededHeight > CONTENT_BOTTOM_LIMIT) {
            doc.addPage();
            currentY = PAGE_MARGIN;
            return true;
          }
          return false;
        };

        // ====================================================================
        // 1. Company Header & Payslip Title (Clean 2-Column Header)
        // ====================================================================
        const startY = PAGE_MARGIN;
        let leftHeaderY = startY;

        doc.fillColor('#6E1D1D').fontSize(14).font('Helvetica-Bold').text(brand.companyName, PAGE_MARGIN, leftHeaderY);
        leftHeaderY = doc.y + 2;

        doc.fontSize(8).font('Helvetica').fillColor('#64748b');
        for (const line of brand.addressLines) {
          if (isValidText(line)) {
            doc.text(line, PAGE_MARGIN, leftHeaderY);
            leftHeaderY = doc.y + 1;
          }
        }

        const contactParts = [
          isValidText(brand.email) ? brand.email : '',
          isValidText(brand.phone) ? `Phone: ${brand.phone}` : '',
        ].filter(Boolean);
        if (contactParts.length) {
          doc.text(contactParts.join('  ·  '), PAGE_MARGIN, leftHeaderY);
          leftHeaderY = doc.y + 1;
        }
        if (isValidText(brand.gstin)) {
          doc.text(`GSTIN: ${brand.gstin}`, PAGE_MARGIN, leftHeaderY);
          leftHeaderY = doc.y + 1;
        }

        // Top Right: Document Title & Reference
        const rightWidth = 240;
        const rightX = PAGE_MARGIN + USABLE_WIDTH - rightWidth;
        let rightHeaderY = startY;

        doc.fillColor('#6E1D1D').fontSize(15).font('Helvetica-Bold').text('EMPLOYEE PAYSLIP', rightX, rightHeaderY, {
          width: rightWidth,
          align: 'right',
        });
        rightHeaderY += 18;

        if (isValidText(payroll.payslipNumber)) {
          doc.fontSize(9).font('Helvetica-Bold').fillColor('#0f172a').text(`Slip No: ${payroll.payslipNumber}`, rightX, rightHeaderY, {
            width: rightWidth,
            align: 'right',
          });
          rightHeaderY += 14;
        }

        if (isValidText(period)) {
          doc.fontSize(8.5).font('Helvetica').fillColor('#64748b').text(`Salary Period: ${period}`, rightX, rightHeaderY, {
            width: rightWidth,
            align: 'right',
          });
          rightHeaderY += 14;
        }

        // Horizontal Rule after Header
        currentY = Math.max(leftHeaderY, rightHeaderY) + 10;
        doc
          .strokeColor('#e2e8f0')
          .lineWidth(1)
          .moveTo(PAGE_MARGIN, currentY)
          .lineTo(PAGE_MARGIN + USABLE_WIDTH, currentY)
          .stroke();
        currentY += 12;

        // ====================================================================
        // 2. Employee Information (2-Column Grid, Populated Fields ONLY)
        // ====================================================================
        const empFields: Array<{ label: string; value: string }> = [];

        if (isValidText(employee?.fullName)) {
          empFields.push({ label: 'Employee Name', value: employee.fullName.trim() });
        }
        if (isValidText(employee?.employeeCode)) {
          empFields.push({ label: 'Employee Code', value: employee.employeeCode.trim() });
        }
        if (isValidText(employee?.department)) {
          empFields.push({ label: 'Department', value: employee.department.trim() });
        }
        if (isValidText(employee?.designation)) {
          empFields.push({ label: 'Designation', value: employee.designation.trim() });
        }
        if (employee?.dateOfJoining) {
          const dojDate = new Date(employee.dateOfJoining);
          if (!isNaN(dojDate.getTime())) {
            empFields.push({
              label: 'Date of Joining',
              value: dojDate.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
            });
          }
        }
        if (isValidText(payroll.status)) {
          empFields.push({ label: 'Payment Status', value: payroll.status.trim() });
        }
        if (isValidText(employee?.bankAccountNumber)) {
          empFields.push({ label: 'Bank Account', value: employee.bankAccountNumber.trim() });
        }
        if (isValidText(employee?.ifsc)) {
          empFields.push({ label: 'IFSC Code', value: employee.ifsc.trim() });
        }
        if (isValidText(employee?.panNumber)) {
          empFields.push({ label: 'PAN Number', value: employee.panNumber.trim() });
        }

        if (empFields.length > 0) {
          ensureSpace(40);
          doc.fontSize(9).font('Helvetica-Bold').fillColor('#6E1D1D').text('EMPLOYEE INFORMATION', PAGE_MARGIN, currentY);
          currentY += 14;

          const colGap = 16;
          const colWidth = (USABLE_WIDTH - colGap) / 2;
          const col1X = PAGE_MARGIN;
          const col2X = PAGE_MARGIN + colWidth + colGap;
          const labelWidth = 100;
          const valueWidth = colWidth - labelWidth;

          for (let i = 0; i < empFields.length; i += 2) {
            ensureSpace(16);
            const field1 = empFields[i];
            const field2 = empFields[i + 1];

            doc.fontSize(8.5).font('Helvetica').fillColor('#64748b').text(`${field1.label}:`, col1X, currentY, { width: labelWidth });
            doc.font('Helvetica-Bold').fillColor('#0f172a').text(field1.value, col1X + labelWidth, currentY, { width: valueWidth });

            if (field2) {
              doc.font('Helvetica').fillColor('#64748b').text(`${field2.label}:`, col2X, currentY, { width: labelWidth });
              doc.font('Helvetica-Bold').fillColor('#0f172a').text(field2.value, col2X + labelWidth, currentY, { width: valueWidth });
            }

            currentY += 15;
          }

          currentY += 4;
          doc
            .strokeColor('#e2e8f0')
            .lineWidth(0.75)
            .moveTo(PAGE_MARGIN, currentY)
            .lineTo(PAGE_MARGIN + USABLE_WIDTH, currentY)
            .stroke();
          currentY += 12;
        }

        // ====================================================================
        // 3. Salary Breakdown Table (Dynamic Positive Components Only!)
        // ====================================================================
        if (attendance) {
          ensureSpace(34);
          doc.fontSize(9).font('Helvetica-Bold').fillColor('#6E1D1D').text('ATTENDANCE', PAGE_MARGIN, currentY);
          currentY += 13;
          const lateTime = attendance.lateMinutes > 0 ? ` (${Math.floor(attendance.lateMinutes / 60)}h ${attendance.lateMinutes % 60}m)` : '';
          const parts = [
            `Working days: ${attendance.workingDays}`,
            `Present: ${attendance.presentDays}`,
            `Half days: ${attendance.halfDays}`,
            `Late: ${attendance.lateDays}${lateTime}`,
            `Absent: ${attendance.absentDays}`,
            `Paid leave: ${attendance.paidLeaveDays}`,
            attendance.unpaidLeaveDays > 0 ? `Unpaid leave: ${attendance.unpaidLeaveDays}` : '',
            attendance.holidays > 0 ? `Holidays: ${attendance.holidays}` : '',
          ].filter(Boolean);
          doc.fontSize(8.5).font('Helvetica').fillColor('#1e293b').text(parts.join('   ·   '), PAGE_MARGIN, currentY, { width: USABLE_WIDTH });
          currentY = doc.y + 10;
        }

        const salaryRows: Array<{ label: string; amountPaise: number }> = [];
        const isInternSlip = Boolean(payroll.isIntern);

        if (isInternSlip) {
          // Intern: one stipend line, nothing else (no tax regime, PF / ESI or deductions)
          salaryRows.push({ label: 'Internship Stipend', amountPaise: payroll.netPayable });
        } else if (typeof snapshot?.basicSalary === 'number' && snapshot.basicSalary > 0) {
          salaryRows.push({ label: 'Basic Salary', amountPaise: snapshot.basicSalary });
        }
        if (!isInternSlip && typeof snapshot?.hra === 'number' && snapshot.hra > 0) {
          salaryRows.push({ label: 'House Rent Allowance (HRA)', amountPaise: snapshot.hra });
        }
        if (!isInternSlip && typeof snapshot?.conveyance === 'number' && snapshot.conveyance > 0) {
          salaryRows.push({ label: 'Travel Allowance', amountPaise: snapshot.conveyance });
        }
        if (!isInternSlip && typeof snapshot?.otherAllowances === 'number' && snapshot.otherAllowances > 0) {
          salaryRows.push({ label: 'Other Allowances', amountPaise: snapshot.otherAllowances });
        }
        if (!isInternSlip && typeof snapshot?.bonus === 'number' && snapshot.bonus > 0) {
          salaryRows.push({ label: 'Bonus / Incentives', amountPaise: snapshot.bonus });
        }

        // Include any additional dynamic positive allowances from snapshot
        if (!isInternSlip && snapshot && typeof snapshot === 'object') {
          const standardKeys = new Set([
            'basicSalary',
            'hra',
            'conveyance',
            'otherAllowances',
            'bonus',
            'grossSalary',
            'deductions',
            'netSalary',
            'pfEnabled',
            'pfPercent',
            'esiEnabled',
            'esiPercent',
            '_id',
            'id',
            'createdAt',
            'updatedAt',
            '__v',
          ]);
          for (const [key, val] of Object.entries(snapshot)) {
            if (!standardKeys.has(key) && typeof val === 'number' && val > 0) {
              const formattedLabel = key
                .replace(/([A-Z])/g, ' $1')
                .replace(/^./, (str) => str.toUpperCase())
                .trim();
              salaryRows.push({ label: formattedLabel, amountPaise: val });
            }
          }
        }

        ensureSpace(50);
        doc.fontSize(9).font('Helvetica-Bold').fillColor('#6E1D1D').text('SALARY BREAKDOWN', PAGE_MARGIN, currentY);
        currentY += 14;

        const drawTableHeader = () => {
          doc.rect(PAGE_MARGIN, currentY, USABLE_WIDTH, 18).fill('#f8fafc');
          doc
            .strokeColor('#cbd5e1')
            .lineWidth(0.75)
            .rect(PAGE_MARGIN, currentY, USABLE_WIDTH, 18)
            .stroke();

          doc.fontSize(8.5).font('Helvetica-Bold').fillColor('#475569');
          doc.text('COMPONENT', PAGE_MARGIN + 10, currentY + 4, { width: USABLE_WIDTH * 0.65 });
          doc.text('AMOUNT', PAGE_MARGIN + USABLE_WIDTH * 0.65, currentY + 4, {
            width: USABLE_WIDTH * 0.35 - 10,
            align: 'right',
          });
          currentY += 18;
        };

        drawTableHeader();

        // Component Body Rows
        for (const item of salaryRows) {
          if (ensureSpace(20)) {
            drawTableHeader();
          }

          doc
            .strokeColor('#f1f5f9')
            .lineWidth(0.5)
            .moveTo(PAGE_MARGIN, currentY + 16)
            .lineTo(PAGE_MARGIN + USABLE_WIDTH, currentY + 16)
            .stroke();

          doc.fontSize(8.5).font('Helvetica').fillColor('#1e293b');
          doc.text(item.label, PAGE_MARGIN + 10, currentY + 4, { width: USABLE_WIDTH * 0.65 });
          doc.font('Helvetica-Bold').fillColor('#0f172a').text(formatPaise(item.amountPaise), PAGE_MARGIN + USABLE_WIDTH * 0.65, currentY + 4, {
            width: USABLE_WIDTH * 0.35 - 10,
            align: 'right',
          });
          currentY += 17;
        }

        // Gross Salary Row (ONLY if > 0; an intern slip is just the stipend line)
        if (!isInternSlip && typeof payroll.grossSalary === 'number' && payroll.grossSalary > 0) {
          if (ensureSpace(20)) {
            drawTableHeader();
          }

          doc
            .strokeColor('#cbd5e1')
            .lineWidth(0.75)
            .moveTo(PAGE_MARGIN, currentY)
            .lineTo(PAGE_MARGIN + USABLE_WIDTH, currentY)
            .stroke();

          doc.fontSize(8.5).font('Helvetica-Bold').fillColor('#0f172a');
          doc.text(breakdown ? 'Monthly Salary' : 'Gross Salary', PAGE_MARGIN + 10, currentY + 4, { width: USABLE_WIDTH * 0.65 });
          doc.text(formatPaise(payroll.grossSalary), PAGE_MARGIN + USABLE_WIDTH * 0.65, currentY + 4, {
            width: USABLE_WIDTH * 0.35 - 10,
            align: 'right',
          });
          currentY += 17;
        }

        // Itemised deductions (slips generated from attendance)
        const deductionRows: Array<{ label: string; amountPaise: number }> = [];
        if (breakdown) {
          const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`;
          if (breakdown.notEmployedDeduction > 0) {
            deductionRows.push({ label: `Days not employed (${days(attendance?.notEmployedDays ?? 0)})`, amountPaise: breakdown.notEmployedDeduction });
          }
          if (breakdown.absentDeduction > 0) {
            deductionRows.push({ label: `Absent / unpaid leave (${days(breakdown.absentDaysCounted)})`, amountPaise: breakdown.absentDeduction });
          }
          if (breakdown.halfDayDeduction > 0) {
            deductionRows.push({ label: `Half days (${days(breakdown.halfDaysCounted)})`, amountPaise: breakdown.halfDayDeduction });
          }
          if (breakdown.lateDeduction > 0) {
            const mins = breakdown.lateMinutesCounted;
            const time = mins > 0 ? `, ${Math.floor(mins / 60)}h ${mins % 60}m` : '';
            deductionRows.push({ label: `Late coming (${days(breakdown.lateDaysCounted)}${time})`, amountPaise: breakdown.lateDeduction });
          }
          if (breakdown.pfAmount > 0) {
            deductionRows.push({ label: `Provident Fund (PF ${snapshot?.pfPercent ?? 0}%)`, amountPaise: breakdown.pfAmount });
          }
          if (breakdown.esiAmount > 0) {
            deductionRows.push({ label: `ESI (${snapshot?.esiPercent ?? 0}%)`, amountPaise: breakdown.esiAmount });
          }
        }
        for (const item of deductionRows) {
          if (ensureSpace(20)) drawTableHeader();
          doc.fontSize(8.5).font('Helvetica').fillColor('#b91c1c');
          doc.text(item.label, PAGE_MARGIN + 10, currentY + 4, { width: USABLE_WIDTH * 0.65 });
          doc.text(`- ${formatPaise(item.amountPaise)}`, PAGE_MARGIN + USABLE_WIDTH * 0.65, currentY + 4, {
            width: USABLE_WIDTH * 0.35 - 10,
            align: 'right',
          });
          currentY += 17;
        }

        // Deductions Row (ONLY if payroll.deductions > 0!)
        if (typeof payroll.deductions === 'number' && payroll.deductions > 0) {
          if (ensureSpace(20)) {
            drawTableHeader();
          }

          doc
            .strokeColor('#f1f5f9')
            .lineWidth(0.5)
            .moveTo(PAGE_MARGIN, currentY)
            .lineTo(PAGE_MARGIN + USABLE_WIDTH, currentY)
            .stroke();

          doc.fontSize(8.5).font('Helvetica-Bold').fillColor('#b91c1c');
          doc.text('Total Deductions', PAGE_MARGIN + 10, currentY + 4, { width: USABLE_WIDTH * 0.65 });
          doc.text(`- ${formatPaise(payroll.deductions)}`, PAGE_MARGIN + USABLE_WIDTH * 0.65, currentY + 4, {
            width: USABLE_WIDTH * 0.35 - 10,
            align: 'right',
          });
          currentY += 17;
        }

        // Net Payable Amount Highlight Box (Kept tightly with salary breakdown!)
        ensureSpace(26);
        doc.rect(PAGE_MARGIN, currentY, USABLE_WIDTH, 22).fill('#F8E6E6');
        doc
          .strokeColor('#6E1D1D')
          .lineWidth(1)
          .rect(PAGE_MARGIN, currentY, USABLE_WIDTH, 22)
          .stroke();

        doc.fontSize(9.5).font('Helvetica-Bold').fillColor('#6E1D1D');
        doc.text('Net Payable Amount', PAGE_MARGIN + 10, currentY + 6, { width: USABLE_WIDTH * 0.65 });
        doc.text(formatPaise(payroll.netPayable ?? 0), PAGE_MARGIN + USABLE_WIDTH * 0.65, currentY + 6, {
          width: USABLE_WIDTH * 0.35 - 10,
          align: 'right',
        });
        currentY += 26;

        // ====================================================================
        // 4. Payment Details (ONLY Rendered if Populated!)
        // ====================================================================
        const paymentFields: Array<{ label: string; value: string }> = [];

        if (payroll.paymentDate) {
          const pDate = new Date(payroll.paymentDate);
          if (!isNaN(pDate.getTime())) {
            paymentFields.push({
              label: 'Payment Date',
              value: pDate.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
            });
          }
        }

        if (isValidText(payroll.paymentMethod)) {
          const methodMap: Record<string, string> = {
            bank_transfer: 'Bank Transfer',
            upi: 'UPI',
            cheque: 'Cheque',
            cash: 'Cash',
          };
          const methodLabel = methodMap[payroll.paymentMethod!.trim()] || payroll.paymentMethod!.trim();
          paymentFields.push({ label: 'Payment Method', value: methodLabel });
        }

        if (isValidText(payroll.transactionReference) && payroll.paymentMethod !== 'cash') {
          paymentFields.push({ label: 'Transaction Reference', value: payroll.transactionReference!.trim() });
        }

        if (isValidText(payroll.notes)) {
          paymentFields.push({ label: 'Payment Remarks', value: payroll.notes!.trim() });
        }

        if (paymentFields.length > 0) {
          currentY += 8;
          ensureSpace(40);
          doc.fontSize(9).font('Helvetica-Bold').fillColor('#6E1D1D').text('PAYMENT DETAILS', PAGE_MARGIN, currentY);
          currentY += 14;

          const colGap = 16;
          const colWidth = (USABLE_WIDTH - colGap) / 2;
          const col1X = PAGE_MARGIN;
          const col2X = PAGE_MARGIN + colWidth + colGap;
          const labelWidth = 110;
          const valueWidth = colWidth - labelWidth;

          for (let i = 0; i < paymentFields.length; i += 2) {
            ensureSpace(16);
            const f1 = paymentFields[i];
            const f2 = paymentFields[i + 1];

            doc.fontSize(8.5).font('Helvetica').fillColor('#64748b').text(`${f1.label}:`, col1X, currentY, { width: labelWidth });
            doc.font('Helvetica-Bold').fillColor('#0f172a').text(f1.value, col1X + labelWidth, currentY, { width: valueWidth });

            if (f2) {
              doc.font('Helvetica').fillColor('#64748b').text(`${f2.label}:`, col2X, currentY, { width: labelWidth });
              doc.font('Helvetica-Bold').fillColor('#0f172a').text(f2.value, col2X + labelWidth, currentY, { width: valueWidth });
            }

            currentY += 15;
          }

          currentY += 4;
          doc
            .strokeColor('#e2e8f0')
            .lineWidth(0.75)
            .moveTo(PAGE_MARGIN, currentY)
            .lineTo(PAGE_MARGIN + USABLE_WIDTH, currentY)
            .stroke();
          currentY += 10;
        }

        // ====================================================================
        // 5. Computer-Generated Notice
        // ====================================================================
        const spaceLeft = CONTENT_BOTTOM_LIMIT - currentY;
        let noticeY: number;
        if (currentY > 480 && spaceLeft >= 25) {
          noticeY = doc.page.height - 58;
        } else {
          noticeY = currentY + 16;
        }

        doc
          .fontSize(7.5)
          .font('Helvetica')
          .fillColor('#94a3b8')
          .text(
            'This is a computer-generated payslip and does not require a physical signature.',
            PAGE_MARGIN,
            noticeY,
            { width: USABLE_WIDTH, align: 'center', lineBreak: false },
          );
      },
    });
  }
}
