import { z } from 'zod';
import { PAYROLL_STATUSES, SALARY_PAYMENT_METHODS } from './payroll.model.js';

export const objectId = z
  .string()
  .trim()
  .regex(/^[0-9a-fA-F]{24}$/, 'Not a valid id');

export const isoDate = z.coerce.date();

const paise = z.coerce.number().int('Amount must be in whole paise').min(0);
const percent = z.coerce.number().min(0).max(100);

/**
 * Salary structure. All amounts are monthly, in paise.
 * HR enters the total monthly salary first, then splits it into components that
 * must add up to it exactly. PF / ESI are percentages taken off each month.
 */
export const upsertSalarySchema = z
  .object({
    effectiveFrom: isoDate.optional().default(() => new Date()),
    monthlySalary: paise.refine((v) => v > 0, 'Monthly salary must be greater than 0'),
    basicSalary: paise,
    hra: paise.optional().default(0),
    /** Travel allowance. */
    conveyance: paise.optional().default(0),
    otherAllowances: paise.optional().default(0),
    pfEnabled: z.boolean().optional().default(false),
    pfPercent: percent.optional().default(0),
    esiEnabled: z.boolean().optional().default(false),
    esiPercent: percent.optional().default(0),
    notes: z.string().trim().optional(),
  })
  .refine((d) => d.basicSalary + d.hra + d.conveyance + d.otherAllowances === d.monthlySalary, {
    message: 'Basic + HRA + Travel Allowance + Other Allowances must add up to the monthly salary',
    path: ['basicSalary'],
  })
  .refine((d) => !d.pfEnabled || d.pfPercent > 0, { message: 'Enter the PF percentage', path: ['pfPercent'] })
  .refine((d) => !d.esiEnabled || d.esiPercent > 0, { message: 'Enter the ESI percentage', path: ['esiPercent'] });

/** HR / admin review of a generated slip. Amounts in paise. */
export const reviewPayrollSchema = z.object({
  absentDaysCounted: z.coerce.number().min(0).max(31).optional(),
  halfDaysCounted: z.coerce.number().min(0).max(31).optional(),
  halfDayDeduction: paise.optional(),
  lateDaysCounted: z.coerce.number().min(0).max(31).optional(),
  lateMinutesCounted: z.coerce.number().min(0).optional(),
  lateDeduction: paise.optional(),
  reviewNote: z.string().trim().max(500).optional(),
  /** Intern slips only: the amount to pay, in paise (no deductions are applied). */
  internAmount: paise.optional(),
  /** Re-read attendance for the month before applying the numbers above. */
  refreshAttendance: z.boolean().optional(),
});

export const generatePayrollSchema = z.object({
  salaryMonth: z.coerce.number().int().min(1).max(12),
  salaryYear: z.coerce.number().int().min(2000).max(2100),
  employeeIds: z.array(z.string().trim().min(1)).optional(),
});

export const processPaymentSchema = z.object({
  paymentDate: isoDate,
  paymentMethod: z.enum(SALARY_PAYMENT_METHODS),
  transactionReference: z.string().trim().optional(),
  notes: z.string().trim().optional(),
});

export const listPayrollQuerySchema = z.object({
  month: z.coerce.number().int().min(1).max(12).optional(),
  year: z.coerce.number().int().min(2000).optional(),
  department: z.string().trim().optional(),
  employeeId: z.string().trim().optional(),
  status: z.enum(PAYROLL_STATUSES).optional(),
  search: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export type UpsertSalaryInput = z.infer<typeof upsertSalarySchema>;
export type ReviewPayrollInput = z.infer<typeof reviewPayrollSchema>;
export type GeneratePayrollInput = z.infer<typeof generatePayrollSchema>;
export type ProcessPaymentInput = z.infer<typeof processPaymentSchema>;
export type ListPayrollQuery = z.infer<typeof listPayrollQuerySchema>;
