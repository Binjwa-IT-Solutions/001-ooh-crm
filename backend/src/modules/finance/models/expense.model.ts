import mongoose, { Schema, Types } from 'mongoose';
import { basePlugin, type BaseDocument } from '../../../core/db/basePlugin.js';
import { PAYMENT_OUT_METHODS, type PaymentOutMethod } from './paymentOut.model.js';

/**
 * Company expenses that aren't vendor payments against a campaign: rent, bills,
 * laptops, water cans, travel… (Payments → Expenses).
 *
 * An expense is an itemised bill: one or more lines (item, qty, unit, rate, GST %),
 * plus bill-level discount and other charges. The server computes every total —
 * the client never sends an amount. All money is integer paise.
 */
export const EXPENSE_CATEGORIES = [
  'rent',
  'utilities',
  'internet_phone',
  'it_equipment',
  'furniture_fixtures',
  'office_supplies',
  'printing_stationery',
  'pantry_housekeeping',
  'travel',
  'food_refreshments',
  'courier_postage',
  'repairs_maintenance',
  'software_subscriptions',
  'marketing',
  'professional_fees',
  'insurance',
  'staff_welfare',
  'bank_charges',
  'taxes_fees',
  'other',
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
/** One of EXPENSE_CATEGORIES, or a category typed in by hand (stored as typed). */
export type ExpenseCategoryValue = ExpenseCategory | (string & {});

/** GST slabs allowed on a line (same choices as invoices; 28 kept for older entries). */
export const EXPENSE_GST_RATES = [0, 5, 12, 18, 28, 40] as const;
/** GST = intra-state (CGST + SGST, half each); IGST = inter-state, one tax. */
export const EXPENSE_GST_TYPES = ['GST', 'IGST'] as const;
export type ExpenseGstType = (typeof EXPENSE_GST_TYPES)[number];

export interface IExpenseItem {
  /** Typed freely, e.g. "Dell Latitude 5440 laptop", "20L water can". */
  name: string;
  quantity: number;
  /** pcs, box, kg, month… (free text, short). */
  unit: string;
  /** Paise per unit, as entered (incl. or excl. GST per `ratesIncludeGst`). */
  rate: number;
  gstRate: number;
  gstType: ExpenseGstType;
  /** Paise, computed. */
  taxableAmount: number;
  taxAmount: number;
  total: number;
}

/** A photo / PDF of the bill, kept with the expense it belongs to. */
export interface IExpenseBillFile {
  /** Storage key (the URL is worked out when read). */
  key: string;
  name: string;
  size: number;
  contentType: string;
  uploadedAt: Date;
}

export interface IExpense extends BaseDocument {
  /** Short summary, e.g. "10 laptops for new sales team". Derived from the items when left blank. */
  title: string;
  category: ExpenseCategoryValue;
  /** Who was paid: shop, landlord, person… */
  paidTo?: string;
  vendorGstin?: string;
  billNumber?: string;
  billDate?: Date | null;
  items: IExpenseItem[];
  /** Whether the item rates already include GST (typical of shop receipts / MRP). */
  ratesIncludeGst: boolean;
  /** Paise, computed: sum of line taxable amounts. */
  subtotal: number;
  /** Paise, computed: sum of line GST. */
  taxAmount: number;
  /** Paise: delivery, installation, packing… */
  otherCharges: number;
  /** Paise: discount on the whole bill. */
  discount: number;
  /** Paise: what was actually paid = subtotal + tax + other charges − discount. */
  amount: number;
  /** Long-lived purchase kept as a company asset (laptops, furniture…), not consumed. */
  isAsset: boolean;
  paidAt: Date;
  method: PaymentOutMethod;
  transactionId?: string;
  notes?: string;
  recordedByName?: string;
  /** Optional scans / photos of the bill. */
  billFiles?: IExpenseBillFile[];
  reconciled: boolean;
  reconciledAt?: Date | null;
  reconciledBy?: Types.ObjectId | null;
  reconciledByName?: string;
}

const itemSchema = new Schema<IExpenseItem>(
  {
    name: { type: String, required: true, trim: true },
    quantity: { type: Number, required: true, min: 0 },
    unit: { type: String, trim: true, default: 'pcs' },
    rate: { type: Number, required: true, min: 0 },
    gstRate: { type: Number, default: 0 },
    gstType: { type: String, enum: EXPENSE_GST_TYPES, default: 'GST' },
    taxableAmount: { type: Number, default: 0 },
    taxAmount: { type: Number, default: 0 },
    total: { type: Number, default: 0 },
  },
  { _id: false },
);

const billFileSchema = new Schema<IExpenseBillFile>(
  {
    key: { type: String, required: true },
    name: { type: String, trim: true, default: 'Bill' },
    size: { type: Number, default: 0 },
    contentType: { type: String, default: '' },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const expenseSchema = new Schema<IExpense>(
  {
    title: { type: String, required: true, trim: true },
    // A preset key (EXPENSE_CATEGORIES) or custom text typed on the form.
    category: { type: String, required: true, trim: true, maxlength: 60, index: true },
    paidTo: { type: String, trim: true, default: '' },
    vendorGstin: { type: String, trim: true, uppercase: true, default: '' },
    billNumber: { type: String, trim: true, default: '' },
    billDate: { type: Date, default: null },
    items: { type: [itemSchema], default: [] },
    ratesIncludeGst: { type: Boolean, default: false },
    subtotal: { type: Number, default: 0 },
    taxAmount: { type: Number, default: 0 },
    otherCharges: { type: Number, default: 0 },
    discount: { type: Number, default: 0 },
    amount: { type: Number, required: true, min: 1 },
    isAsset: { type: Boolean, default: false, index: true },
    paidAt: { type: Date, required: true, index: true },
    method: { type: String, enum: PAYMENT_OUT_METHODS, required: true },
    transactionId: { type: String, trim: true, default: '' },
    notes: { type: String, trim: true, default: '' },
    recordedByName: { type: String, trim: true, default: '' },
    billFiles: { type: [billFileSchema], default: [] },
    reconciled: { type: Boolean, default: false, index: true },
    reconciledAt: { type: Date, default: null },
    reconciledBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    reconciledByName: { type: String, trim: true, default: '' },
  },
  { timestamps: true },
);

expenseSchema.plugin(basePlugin);
expenseSchema.index({ category: 1, paidAt: -1 });
// The Expenses list: newest first, page by page.
expenseSchema.index({ deletedAt: 1, paidAt: -1, createdAt: -1, _id: -1 });

export const Expense =
  (mongoose.models.Expense as mongoose.Model<IExpense>) ?? mongoose.model<IExpense>('Expense', expenseSchema);
