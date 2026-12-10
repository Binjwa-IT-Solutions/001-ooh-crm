import type { Employee } from '../employees/types';

export type PayrollStatus =
  | 'Draft'
  | 'Pending'
  | 'Processed'
  | 'Paid'
  | 'Failed'
  | 'Cancelled';

export type SalaryPaymentMethod =
  | 'bank_transfer'
  | 'cheque'
  | 'cash'
  | 'upi';

export interface SalaryHistoryItem {
  effectiveFrom: string;
  basicSalary: number; // paise
  hra: number;
  conveyance: number;
  otherAllowances: number;
  bonus: number;
  grossSalary: number;
  deductions: number;
  netSalary: number;
  notes?: string;
  updatedBy?: { _id: string; name: string; email: string } | string;
  updatedByName?: string;
  createdAt: string;
}

export interface SalaryStructure {
  id: string;
  employeeId: string;
  effectiveFrom: string;
  basicSalary: number; // paise
  hra: number;
  /** Travel allowance (stored as `conveyance`). */
  conveyance: number;
  otherAllowances: number;
  bonus: number;
  /** Total monthly salary. */
  grossSalary: number;
  /** PF + ESI on the full monthly salary. */
  deductions: number;
  netSalary: number;
  pfEnabled?: boolean;
  pfPercent?: number;
  esiEnabled?: boolean;
  esiPercent?: number;
  notes?: string;
  updatedBy?: string;
  history: SalaryHistoryItem[];
  createdAt: string;
  updatedAt: string;
}

export interface SalaryStructureSnapshot {
  basicSalary: number;
  hra: number;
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

export interface PayrollAttendance {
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

export interface PayrollBreakdown {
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

export type PayrollReviewStatus = 'needs_review' | 'ready' | 'reviewed';

export interface Payroll {
  id: string;
  _id?: string;
  payslipNumber: string;
  employeeId: Employee;
  salaryMonth: number;
  salaryYear: number;
  periodLabel: string;
  salaryStructureSnapshot: SalaryStructureSnapshot;
  attendance?: PayrollAttendance | null;
  breakdown?: PayrollBreakdown | null;
  reviewStatus?: PayrollReviewStatus;
  reviewNote?: string;
  reviewedByName?: string;
  reviewedAt?: string | null;
  /** Intern slip: HR enters the amount; no tax / PF / ESI / attendance deductions. */
  isIntern?: boolean;
  /** Monthly amount configured in the intern's salary structure (paise, 0 if none). */
  internConfiguredAmount?: number;
  /** Amount HR decided to pay (paise; null until reviewed). */
  internAmount?: number | null;
  grossSalary: number;
  deductions: number;
  netPayable: number;
  status: PayrollStatus;
  paymentDate?: string | null;
  paymentMethod?: SalaryPaymentMethod | null;
  transactionReference?: string;
  notes?: string;
  paidAt?: string | null;
  createdAt: string;
}

/** All amounts monthly, in paise. Components must add up to monthlySalary. */
export interface UpsertSalaryPayload {
  monthlySalary: number;
  basicSalary: number;
  hra?: number;
  /** Travel allowance. */
  conveyance?: number;
  otherAllowances?: number;
  pfEnabled?: boolean;
  pfPercent?: number;
  esiEnabled?: boolean;
  esiPercent?: number;
  effectiveFrom?: string;
  notes?: string;
}

/** HR review of a slip. Amounts in paise. */
export interface ReviewPayrollPayload {
  absentDaysCounted?: number;
  halfDaysCounted?: number;
  halfDayDeduction?: number;
  lateDaysCounted?: number;
  lateMinutesCounted?: number;
  lateDeduction?: number;
  reviewNote?: string;
  /** Intern slips: the amount to pay, in paise. */
  internAmount?: number;
  refreshAttendance?: boolean;
}

export interface GeneratePayrollPayload {
  salaryMonth: number;
  salaryYear: number;
  employeeIds?: string[];
}

export interface ProcessPaymentPayload {
  paymentDate: string;
  paymentMethod: SalaryPaymentMethod;
  transactionReference?: string;
  notes?: string;
}

export interface PayrollListResponse {
  items: Payroll[];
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
}
