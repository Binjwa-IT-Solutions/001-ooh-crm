import mongoose, { Schema, Types } from 'mongoose';
import { basePlugin, type BaseDocument } from '../../core/db/basePlugin.js';

export const PAYROLL_STATUSES = [
  'Draft',
  'Pending',
  'Processed',
  'Paid',
  'Failed',
  'Cancelled',
] as const;

export type PayrollStatus = (typeof PAYROLL_STATUSES)[number];

export const SALARY_PAYMENT_METHODS = [
  'bank_transfer',
  'cheque',
  'cash',
  'upi',
] as const;

export type SalaryPaymentMethod = (typeof SALARY_PAYMENT_METHODS)[number];

export interface ISalaryStructureSnapshot {
  basicSalary: number;
  hra: number;
  /** Travel allowance. */
  conveyance: number;
  otherAllowances: number;
  bonus: number;
  grossSalary: number;
  deductions: number;
  netSalary: number;
  pfEnabled?: boolean;
  pfPercent?: number;
  esiEnabled?: boolean;
  esiPercent?: number;
}

/** Attendance for the salary month, as counted when the slip was generated / re-synced. */
export interface IPayrollAttendance {
  workingDays: number;
  notEmployedDays: number;
  presentDays: number;
  halfDays: number;
  lateDays: number;
  lateMinutes: number;
  absentDays: number;
  paidLeaveDays: number;
  unpaidLeaveDays: number;
  holidays: number;
  upcomingDays: number;
}

/** How the net payable was reached — attendance deductions (some set by HR) then PF / ESI. */
export interface IPayrollBreakdown {
  perDayRate: number;
  absentDaysCounted: number;
  absentDeduction: number;
  notEmployedDeduction: number;
  halfDaysCounted: number;
  halfDayDeduction: number;
  lateDaysCounted: number;
  lateMinutesCounted: number;
  lateDeduction: number;
  earnedSalary: number;
  pfAmount: number;
  esiAmount: number;
}

/** needs_review → half days / late arrivals for HR to decide; ready → nothing to decide; reviewed → HR saved it. */
export const PAYROLL_REVIEW_STATUSES = ['needs_review', 'ready', 'reviewed'] as const;
export type PayrollReviewStatus = (typeof PAYROLL_REVIEW_STATUSES)[number];

export interface IPayroll extends BaseDocument {
  payslipNumber: string;
  employeeId: Types.ObjectId;
  salaryMonth: number; // 1-12
  salaryYear: number;
  periodLabel: string; // e.g. "October 2026"
  salaryStructureSnapshot: ISalaryStructureSnapshot;
  attendance?: IPayrollAttendance | null;
  breakdown?: IPayrollBreakdown | null;
  reviewStatus?: PayrollReviewStatus;
  reviewNote?: string;
  reviewedBy?: Types.ObjectId | null;
  reviewedByName?: string;
  reviewedAt?: Date | null;
  /**
   * Intern slip: no tax regime, PF / ESI or attendance deductions. Always created
   * as needs_review; HR / admin / GM enter the amount to pay (internAmount).
   */
  isIntern?: boolean;
  /** Monthly amount configured in the intern's salary structure (0 when none) — shown for reference. */
  internConfiguredAmount?: number;
  /** Amount HR decided to pay, in paise (null until reviewed). */
  internAmount?: number | null;
  /** Monthly salary from the structure (before attendance deductions). */
  grossSalary: number;
  /** Everything taken off: attendance deductions + PF + ESI. */
  deductions: number;
  netPayable: number;
  status: PayrollStatus;
  paymentDate?: Date | null;
  paymentMethod?: SalaryPaymentMethod | null;
  transactionReference?: string;
  notes?: string;
  processedBy?: Types.ObjectId | null;
  paidAt?: Date | null;
}

const salaryStructureSnapshotSchema = new Schema<ISalaryStructureSnapshot>(
  {
    basicSalary: { type: Number, required: true },
    hra: { type: Number, default: 0 },
    conveyance: { type: Number, default: 0 },
    otherAllowances: { type: Number, default: 0 },
    bonus: { type: Number, default: 0 },
    grossSalary: { type: Number, required: true },
    deductions: { type: Number, default: 0 },
    netSalary: { type: Number, required: true },
    pfEnabled: { type: Boolean, default: false },
    pfPercent: { type: Number, default: 0 },
    esiEnabled: { type: Boolean, default: false },
    esiPercent: { type: Number, default: 0 },
  },
  { _id: false },
);

const num = { type: Number, default: 0 };

const payrollAttendanceSchema = new Schema<IPayrollAttendance>(
  {
    workingDays: num,
    notEmployedDays: num,
    presentDays: num,
    halfDays: num,
    lateDays: num,
    lateMinutes: num,
    absentDays: num,
    paidLeaveDays: num,
    unpaidLeaveDays: num,
    holidays: num,
    upcomingDays: num,
  },
  { _id: false },
);

const payrollBreakdownSchema = new Schema<IPayrollBreakdown>(
  {
    perDayRate: num,
    absentDaysCounted: num,
    absentDeduction: num,
    notEmployedDeduction: num,
    halfDaysCounted: num,
    halfDayDeduction: num,
    lateDaysCounted: num,
    lateMinutesCounted: num,
    lateDeduction: num,
    earnedSalary: num,
    pfAmount: num,
    esiAmount: num,
  },
  { _id: false },
);

const payrollSchema = new Schema<IPayroll>({
  payslipNumber: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    index: true,
  },
  employeeId: {
    type: Schema.Types.ObjectId,
    ref: 'Employee',
    required: true,
    index: true,
  },
  salaryMonth: {
    type: Number,
    required: true,
    min: 1,
    max: 12,
  },
  salaryYear: {
    type: Number,
    required: true,
    min: 2000,
  },
  periodLabel: {
    type: String,
    required: true,
    trim: true,
  },
  salaryStructureSnapshot: {
    type: salaryStructureSnapshotSchema,
    required: true,
  },
  attendance: { type: payrollAttendanceSchema, default: null },
  breakdown: { type: payrollBreakdownSchema, default: null },
  reviewStatus: { type: String, enum: PAYROLL_REVIEW_STATUSES, default: 'ready', index: true },
  reviewNote: { type: String, trim: true, default: '' },
  reviewedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  reviewedByName: { type: String, trim: true, default: '' },
  reviewedAt: { type: Date, default: null },
  isIntern: { type: Boolean, default: false, index: true },
  internConfiguredAmount: { type: Number, default: 0, min: 0 },
  internAmount: { type: Number, default: null, min: 0 },
  grossSalary: {
    type: Number,
    required: true,
    min: 0,
  },
  deductions: {
    type: Number,
    default: 0,
    min: 0,
  },
  netPayable: {
    type: Number,
    required: true,
    min: 0,
  },
  status: {
    type: String,
    enum: PAYROLL_STATUSES,
    default: 'Pending',
    index: true,
  },
  paymentDate: {
    type: Date,
    default: null,
  },
  paymentMethod: {
    type: String,
    enum: [...SALARY_PAYMENT_METHODS, null],
    default: null,
  },
  transactionReference: {
    type: String,
    trim: true,
    default: '',
  },
  notes: {
    type: String,
    trim: true,
    default: '',
  },
  processedBy: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    default: null,
  },
  paidAt: {
    type: Date,
    default: null,
  },
});

// Enforce single payroll record per employee per month/year
payrollSchema.index({ employeeId: 1, salaryMonth: 1, salaryYear: 1 }, { unique: true });

payrollSchema.plugin(basePlugin);

payrollSchema.set('toJSON', {
  virtuals: true,
  transform: (_doc, ret: any) => {
    ret.id = String(ret._id);
    return ret;
  },
});

payrollSchema.set('toObject', {
  virtuals: true,
  transform: (_doc, ret: any) => {
    ret.id = String(ret._id);
    return ret;
  },
});

export const Payroll =
  (mongoose.models.Payroll as mongoose.Model<IPayroll>) ||
  mongoose.model<IPayroll>('Payroll', payrollSchema);
