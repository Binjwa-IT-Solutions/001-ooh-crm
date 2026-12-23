import { Types } from 'mongoose';
import { z } from 'zod';

import {
  Expense,
  EXPENSE_GST_RATES,
  EXPENSE_GST_TYPES,
  type IExpense,
  type IExpenseItem,
} from '../models/expense.model.js';
import { PAYMENT_OUT_METHODS } from '../models/paymentOut.model.js';
import { amountFromSearch, containsRegex, listTotals, reconciledFilter } from './listQuery.js';
import { NotFoundError, ValidationError, ForbiddenError } from '../../../core/errors/index.js';
import { auditService, diffFields } from '../../../core/audit/index.js';
import type { RequestContext } from '../../../core/context.js';
import { fileService } from '../../../core/files/index.js';

/* ------------------------------------------------------------------ Validation */

const dateSchema = z.coerce.date({ invalid_type_error: 'Enter the payment date' });
const paise = z.coerce.number().int().min(0).max(1e12);
const optionalText = (max: number) => z.string().trim().max(max).optional();

const itemInputSchema = z.object({
  name: z.string().trim().min(1, 'Enter the item name').max(200),
  quantity: z.coerce
    .number({ invalid_type_error: 'Enter the quantity' })
    .positive('Quantity must be more than 0')
    .max(1_000_000),
  unit: z.string().trim().max(20).default('pcs'),
  /** Paise per unit. */
  rate: paise,
  gstRate: z.coerce
    .number()
    .refine((g) => (EXPENSE_GST_RATES as readonly number[]).includes(g), 'GST must be 0, 5, 12, 18 or 40%')
    .default(0),
  gstType: z.enum(EXPENSE_GST_TYPES).default('GST'),
});

export const createExpenseSchema = z
  .object({
    /** Optional: built from the items when left blank. */
    title: optionalText(150),
    /** A preset key (EXPENSE_CATEGORIES) or a category typed in by hand. */
    category: z.string().trim().min(1, 'Choose or type a category').max(60, 'Keep the category under 60 characters'),
    paidTo: optionalText(150),
    vendorGstin: z
      .string()
      .trim()
      .toUpperCase()
      .refine((v) => v === '' || /^[0-9]{2}[A-Z0-9]{13}$/.test(v), 'GSTIN must be 15 characters, e.g. 23ABCDE1234F1Z5')
      .optional(),
    billNumber: optionalText(100),
    billDate: z.union([z.literal(''), z.null(), z.coerce.date()]).optional(),
    items: z.array(itemInputSchema).min(1, 'Add at least one item').max(100, 'At most 100 items per expense'),
    ratesIncludeGst: z.boolean().default(false),
    otherCharges: paise.default(0),
    discount: paise.default(0),
    isAsset: z.boolean().default(false),
    paidAt: dateSchema,
    method: z.enum(PAYMENT_OUT_METHODS, { errorMap: () => ({ message: 'Choose how it was paid' }) }),
    transactionId: optionalText(100),
    notes: optionalText(1000),
  })
  .refine((v) => v.paidAt.getTime() <= Date.now() + 86_400_000, {
    message: 'The payment date cannot be in the future',
    path: ['paidAt'],
  });

export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;

export const listExpensesQuerySchema = z.object({
  category: z.string().trim().max(60).optional(),
  method: z.enum(PAYMENT_OUT_METHODS).optional(),
  reconciled: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  search: z.string().trim().max(100).optional(),
  fromDate: z.string().trim().optional(),
  toDate: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

export type ListExpensesQuery = z.infer<typeof listExpensesQuerySchema>;

/* ------------------------------------------------------------------ Totals */

/**
 * Works out every line and the bill total, in paise. The client shows the same
 * maths as a preview, but only this result is stored.
 */
export function computeExpenseTotals(input: Pick<CreateExpenseInput, 'items' | 'ratesIncludeGst' | 'otherCharges' | 'discount'>) {
  const items: IExpenseItem[] = input.items.map((it) => {
    const gross = Math.round(it.quantity * it.rate);
    const g = it.gstRate || 0;
    const taxableAmount = input.ratesIncludeGst ? Math.round((gross * 100) / (100 + g)) : gross;
    const taxAmount = input.ratesIncludeGst ? gross - taxableAmount : Math.round((gross * g) / 100);
    return {
      name: it.name,
      quantity: it.quantity,
      unit: it.unit || 'pcs',
      rate: it.rate,
      gstRate: g,
      gstType: it.gstType === 'IGST' ? 'IGST' : 'GST',
      taxableAmount,
      taxAmount,
      total: taxableAmount + taxAmount,
    };
  });
  const subtotal = items.reduce((s, i) => s + i.taxableAmount, 0);
  const taxAmount = items.reduce((s, i) => s + i.taxAmount, 0);
  const otherCharges = input.otherCharges || 0;
  const discount = input.discount || 0;
  const amount = subtotal + taxAmount + otherCharges - discount;
  return { items, subtotal, taxAmount, otherCharges, discount, amount };
}

const fmtQty = (q: number) => (Number.isInteger(q) ? String(q) : String(+q.toFixed(3)));

/** "Laptop × 10" or "Laptop × 10 + 2 more". */
function titleFromItems(items: IExpenseItem[]): string {
  const first = items[0];
  const head = first.quantity === 1 ? first.name : `${first.name} × ${fmtQty(first.quantity)}`;
  return (items.length > 1 ? `${head} + ${items.length - 1} more` : head).slice(0, 150);
}

/* ------------------------------------------------------------------ DTO */

export interface ExpenseItemDto {
  name: string;
  quantity: number;
  unit: string;
  rate: number;
  gstRate: number;
  gstType: 'GST' | 'IGST';
  taxableAmount: number;
  taxAmount: number;
  total: number;
}

export interface ExpenseDto {
  id: string;
  title: string;
  category: string;
  paidTo: string;
  vendorGstin: string;
  billNumber: string;
  billDate: string | null;
  items: ExpenseItemDto[];
  ratesIncludeGst: boolean;
  subtotal: number;
  taxAmount: number;
  otherCharges: number;
  discount: number;
  amount: number;
  isAsset: boolean;
  paidAt: string;
  method: string;
  transactionId: string;
  notes: string;
  recordedByName: string;
  /** Optional scans / photos of the bill (url filled in when read). */
  billFiles: { key: string; name: string; size: number; contentType: string; url: string }[];
  recordedAt: string;
  reconciled: boolean;
  reconciledAt: string | null;
  reconciledByName: string;
}

function toDto(doc: IExpense): ExpenseDto {
  const items = (doc.items || []).map((i) => ({
    name: i.name,
    quantity: i.quantity,
    unit: i.unit || 'pcs',
    rate: i.rate,
    gstRate: i.gstRate || 0,
    gstType: i.gstType === 'IGST' ? ('IGST' as const) : ('GST' as const),
    taxableAmount: i.taxableAmount || 0,
    taxAmount: i.taxAmount || 0,
    total: i.total || 0,
  }));
  return {
    id: String(doc._id),
    title: doc.title,
    category: doc.category,
    paidTo: doc.paidTo || '',
    vendorGstin: doc.vendorGstin || '',
    billNumber: doc.billNumber || '',
    billDate: doc.billDate ? doc.billDate.toISOString() : null,
    items,
    ratesIncludeGst: Boolean(doc.ratesIncludeGst),
    // Entries saved before itemised bills have no breakdown: the whole amount is the subtotal.
    subtotal: items.length ? doc.subtotal || 0 : doc.amount,
    taxAmount: doc.taxAmount || 0,
    otherCharges: doc.otherCharges || 0,
    discount: doc.discount || 0,
    amount: doc.amount,
    isAsset: Boolean(doc.isAsset),
    paidAt: doc.paidAt.toISOString(),
    method: doc.method,
    transactionId: doc.transactionId || '',
    notes: doc.notes || '',
    recordedByName: doc.recordedByName || '',
    billFiles: (doc.billFiles || []).map((f) => ({
      key: f.key,
      name: f.name || 'Bill',
      size: f.size || 0,
      contentType: f.contentType || '',
      url: '',
    })),
    recordedAt: ((doc as unknown as { createdAt?: Date }).createdAt ?? doc.paidAt).toISOString(),
    reconciled: Boolean(doc.reconciled),
    reconciledAt: doc.reconciledAt ? doc.reconciledAt.toISOString() : null,
    reconciledByName: doc.reconciledByName || '',
  };
}

/** Bill files are stored by key; the link is worked out here (it may expire with object storage). */
async function withUrls<T extends ExpenseDto>(dtos: T[]): Promise<T[]> {
  await Promise.all(
    dtos.flatMap((d) =>
      d.billFiles.map(async (f) => {
        try {
          f.url = await fileService.url(f.key);
        } catch {
          f.url = '';
        }
      }),
    ),
  );
  return dtos;
}

/** Most bill files one expense can hold. */
export const MAX_BILL_FILES = 5;

function findLive(id: string) {
  if (!Types.ObjectId.isValid(id)) throw new NotFoundError('Expense not found');
  return Expense.findOne({ _id: new Types.ObjectId(id), deletedAt: null });
}

/* ------------------------------------------------------------------ Service */

/** What the form decides, for a new or an edited expense. Every total is worked out here. */
export function expenseFields(input: CreateExpenseInput) {
  const totals = computeExpenseTotals(input);
  if (totals.amount <= 0) {
    throw new ValidationError('The total must be more than ₹0. Check the rates, quantities and discount.');
  }
  return {
    title: input.title || titleFromItems(totals.items),
    category: input.category,
    paidTo: input.paidTo || '',
    vendorGstin: input.vendorGstin || '',
    billNumber: input.billNumber || '',
    billDate: input.billDate instanceof Date ? input.billDate : null,
    ...totals,
    ratesIncludeGst: input.ratesIncludeGst,
    isAsset: input.isAsset,
    paidAt: input.paidAt,
    method: input.method,
    transactionId: input.method === 'cash' ? '' : input.transactionId || '',
    notes: input.notes || '',
  };
}

export const expenseService = {
  async create(input: CreateExpenseInput, ctx: RequestContext): Promise<ExpenseDto> {
    const userId = new Types.ObjectId(ctx.user.id);
    const doc = await Expense.create({
      ...expenseFields(input),
      recordedByName: ctx.user.name || ctx.user.email,
      createdBy: userId,
      updatedBy: userId,
    });
    void auditService.record({
      action: 'create',
      entity: 'Expense',
      entityId: String(doc._id),
      ctx,
      payload: { title: doc.title, category: doc.category, amount: doc.amount, items: doc.items.length, paidAt: doc.paidAt },
    });
    return (await withUrls([toDto(doc)]))[0];
  },

  async list(query: ListExpensesQuery) {
    const filter: Record<string, unknown> = { deletedAt: null };
    if (query.category) filter.category = query.category;
    if (query.method) filter.method = query.method;
    if (query.reconciled !== undefined) filter.reconciled = reconciledFilter(query.reconciled);
    if (query.fromDate || query.toDate) {
      const range: Record<string, Date> = {};
      if (query.fromDate && !Number.isNaN(Date.parse(query.fromDate))) range.$gte = new Date(query.fromDate);
      if (query.toDate && !Number.isNaN(Date.parse(query.toDate))) range.$lte = new Date(query.toDate);
      if (Object.keys(range).length) filter.paidAt = range;
    }
    if (query.search) {
      const rx = containsRegex(query.search);
      const amount = amountFromSearch(query.search);
      filter.$or = [
        ...['title', 'paidTo', 'transactionId', 'billNumber', 'notes', 'recordedByName', 'vendorGstin', 'items.name'].map(
          (field) => ({ [field]: rx }),
        ),
        ...(amount !== null ? [{ amount }] : []),
      ];
    }

    const skip = (query.page - 1) * query.limit;
    const [docs, { total, totalAmount, reconciledCount }, categories] = await Promise.all([
      Expense.find(filter).sort({ paidAt: -1, createdAt: -1, _id: -1 }).skip(skip).limit(query.limit),
      listTotals(Expense, filter),
      // Every category in use, for the filter: the page alone may not have them all.
      Expense.distinct('category', { deletedAt: null }),
    ]);

    return {
      expenses: await withUrls(docs.map(toDto)),
      total,
      totalAmount,
      reconciledCount,
      categories: categories as string[],
      page: query.page,
      pageSize: query.limit,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    };
  },

  async getById(id: string): Promise<ExpenseDto> {
    const doc = await findLive(id);
    if (!doc) throw new NotFoundError('Expense not found');
    return (await withUrls([toDto(doc)]))[0];
  },

  /** Edit an expense: the form sends the whole bill again. Who recorded it is kept. */
  async update(id: string, input: CreateExpenseInput, ctx: RequestContext): Promise<ExpenseDto> {
    const doc = await findLive(id);
    if (!doc) throw new NotFoundError('Expense not found');
    // Same rule as deleting: a reconciled entry is only changed by Admin / GM.
    if (doc.reconciled && !['admin', 'superadmin', 'manager'].includes(ctx.user.role)) {
      throw new ForbiddenError('Reconciled expenses cannot be modified. Contact an administrator.');
    }
    const before = toDto(doc);
    doc.set({ ...expenseFields(input), updatedBy: new Types.ObjectId(ctx.user.id) });
    await doc.save();
    const after = toDto(doc);
    void auditService.record({
      action: 'update',
      entity: 'Expense',
      entityId: id,
      ctx,
      changes: diffFields({ ...before }, { ...after }),
    });
    return (await withUrls([after]))[0];
  },

  /** Attach the photo / PDF of the bill to this expense (optional, up to MAX_BILL_FILES). */
  async addBillFiles(id: string, files: Express.Multer.File[], ctx: RequestContext): Promise<ExpenseDto> {
    const doc = await findLive(id);
    if (!doc) throw new NotFoundError('Expense not found');
    if (files.length === 0) throw new ValidationError('Choose a bill to upload');
    if (doc.reconciled && !['admin', 'superadmin', 'manager'].includes(ctx.user.role)) {
      throw new ForbiddenError('Reconciled expenses cannot be modified. Contact an administrator.');
    }
    const have = doc.billFiles?.length ?? 0;
    if (have + files.length > MAX_BILL_FILES) {
      throw new ValidationError(`An expense can hold up to ${MAX_BILL_FILES} bill files (${have} already attached).`);
    }
    const added = [];
    for (const file of files) {
      const stored = await fileService.save(file, { folder: 'expenses', ctx });
      added.push({ key: stored.key, name: file.originalname.slice(0, 120), size: stored.size, contentType: stored.contentType, uploadedAt: new Date() });
    }
    doc.billFiles = [...(doc.billFiles ?? []), ...added];
    doc.updatedBy = new Types.ObjectId(ctx.user.id);
    await doc.save();
    void auditService.record({
      action: 'update',
      entity: 'Expense',
      entityId: id,
      ctx,
      changes: [{ field: 'billFiles', from: have, to: doc.billFiles.length }],
    });
    return (await withUrls([toDto(doc)]))[0];
  },

  async removeBillFile(id: string, key: string, ctx: RequestContext): Promise<ExpenseDto> {
    const doc = await findLive(id);
    if (!doc) throw new NotFoundError('Expense not found');
    if (doc.reconciled && !['admin', 'superadmin', 'manager'].includes(ctx.user.role)) {
      throw new ForbiddenError('Reconciled expenses cannot be modified. Contact an administrator.');
    }
    const have = doc.billFiles ?? [];
    if (!have.some((f) => f.key === key)) throw new NotFoundError('Bill file not found');
    doc.billFiles = have.filter((f) => f.key !== key);
    doc.updatedBy = new Types.ObjectId(ctx.user.id);
    await doc.save();
    await fileService.remove(key).catch(() => undefined);
    void auditService.record({
      action: 'update',
      entity: 'Expense',
      entityId: id,
      ctx,
      changes: [{ field: 'billFiles', from: have.length, to: doc.billFiles.length }],
    });
    return (await withUrls([toDto(doc)]))[0];
  },

  async reconcile(id: string, ctx: RequestContext): Promise<ExpenseDto> {
    const doc = await findLive(id);
    if (!doc) throw new NotFoundError('Expense not found');
    if (doc.reconciled) throw new ValidationError('This expense is already reconciled');
    doc.reconciled = true;
    doc.reconciledAt = new Date();
    doc.reconciledBy = new Types.ObjectId(ctx.user.id);
    doc.reconciledByName = ctx.user.name || ctx.user.email;
    doc.updatedBy = new Types.ObjectId(ctx.user.id);
    await doc.save();
    void auditService.record({
      action: 'update',
      entity: 'Expense',
      entityId: id,
      ctx,
      changes: [{ field: 'reconciled', from: false, to: true }],
    });
    return toDto(doc);
  },

  async remove(id: string, ctx: RequestContext): Promise<void> {
    const doc = await findLive(id);
    if (!doc) throw new NotFoundError('Expense not found');
    // Same rule as vendor payments: a reconciled entry is only removed by Admin / GM.
    if (doc.reconciled && !['admin', 'superadmin', 'manager'].includes(ctx.user.role)) {
      throw new ForbiddenError('Reconciled expenses cannot be deleted.');
    }
    doc.deletedAt = new Date();
    doc.updatedBy = new Types.ObjectId(ctx.user.id);
    await doc.save();
    void auditService.record({
      action: 'delete',
      entity: 'Expense',
      entityId: id,
      ctx,
      payload: { title: doc.title, amount: doc.amount },
    });
  },
};
