import mongoose, { Schema, Types } from 'mongoose';
import { basePlugin, type BaseDocument } from '../../core/db/basePlugin.js';

/** What kind of work an HR ATR entry records. */
export const HR_ATR_CATEGORIES = ['Daily update', 'Additional task', 'Other work'] as const;
export type HrAtrCategory = (typeof HR_ATR_CATEGORIES)[number];

/**
 * HR ATR: what an HR person did on a day, entered by themselves (calls made, daily
 * updates, extra tasks, any other work). Interviews conducted are not stored here: they
 * are counted from the Interviews (candidates) page.
 */
export interface IHrAtrEntry extends BaseDocument {
  userId: Types.ObjectId;
  /** The work day, YYYY-MM-DD (India time). */
  date: string;
  category: HrAtrCategory;
  title: string;
  details?: string;
  /** Calls made as part of this entry. */
  callsMade: number;
}

const hrAtrSchema = new Schema<IHrAtrEntry>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/, index: true },
    category: { type: String, enum: HR_ATR_CATEGORIES, default: 'Daily update' },
    title: { type: String, required: true, trim: true, maxlength: 150 },
    details: { type: String, trim: true, default: '', maxlength: 2000 },
    callsMade: { type: Number, default: 0, min: 0, max: 10000 },
  },
  { collection: 'hr_atr_entries' },
);

hrAtrSchema.plugin(basePlugin);
hrAtrSchema.index({ userId: 1, date: -1 });

export const HrAtrEntry = mongoose.model<IHrAtrEntry>('HrAtrEntry', hrAtrSchema);
