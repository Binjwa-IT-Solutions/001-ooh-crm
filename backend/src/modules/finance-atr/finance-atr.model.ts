import mongoose, { Schema, Types } from 'mongoose';
import { basePlugin, type BaseDocument } from '../../core/db/basePlugin.js';

/** What kind of work a Finance ATR entry records. */
export const FINANCE_ATR_CATEGORIES = ['Daily update', 'Additional task', 'Other work'] as const;
export type FinanceAtrCategory = (typeof FINANCE_ATR_CATEGORIES)[number];

/**
 * Finance ATR: what a Finance person did on a day, in their own words (remarks, extra
 * tasks, other work). Bills and payments they made are not stored here: they are counted
 * from Invoices, Purchase Orders, Payments and Expenses.
 */
export interface IFinanceAtrEntry extends BaseDocument {
  userId: Types.ObjectId;
  /** The work day, YYYY-MM-DD (India time). */
  date: string;
  category: FinanceAtrCategory;
  title: string;
  details?: string;
}

const financeAtrSchema = new Schema<IFinanceAtrEntry>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/, index: true },
    category: { type: String, enum: FINANCE_ATR_CATEGORIES, default: 'Daily update' },
    title: { type: String, required: true, trim: true, maxlength: 150 },
    details: { type: String, trim: true, default: '', maxlength: 2000 },
  },
  { collection: 'finance_atr_entries' },
);

financeAtrSchema.plugin(basePlugin);
financeAtrSchema.index({ userId: 1, date: -1 });

export const FinanceAtrEntry = mongoose.model<IFinanceAtrEntry>('FinanceAtrEntry', financeAtrSchema);
