import mongoose, { Schema, Types } from 'mongoose';
import { basePlugin, type BaseDocument } from '../../../core/db/basePlugin.js';

export const PAYMENT_OUT_METHODS = [
  'bank_transfer',
  'cheque',
  'cash',
  'upi',
  'credit_card',
] as const;

export const PAYMENT_OUT_CATEGORIES = [
  'media_cost',
  'production_cost',
  'logistics',
  'other',
] as const;

export type PaymentOutMethod = (typeof PAYMENT_OUT_METHODS)[number];
export type PaymentOutCategory = (typeof PAYMENT_OUT_CATEGORIES)[number];

/** The part of a payment applied to one purchase invoice (paise). */
export interface IPaymentOutAllocation {
  poId: Types.ObjectId;
  campaignId?: Types.ObjectId | null;
  amount: number;
}

export interface IPaymentOut extends BaseDocument {
  /** Campaign of the first bill paid; null for a payment that is all advance. */
  campaignId: Types.ObjectId | null;
  vendorId: Types.ObjectId;
  /** First purchase invoice this payment pays (kept for older screens; totals use `allocations`). */
  poId?: Types.ObjectId | null;
  /** `v:<vendorId>` = the payment is spread over the vendor's purchase invoices, oldest first. */
  partyKey?: string | null;
  /** Purchase invoices this payment pays, oldest first. amount − Σ allocations = advance. */
  allocations?: IPaymentOutAllocation[];
  /** Amount paid to the vendor (bank), in integer paise (e.g. ₹30,000.00 = 3000000) */
  amount: number;
  /**
   * TDS we deducted before paying the vendor (paise). The bills are settled by
   * `amount + tdsAmount`; the TDS is a payable we deposit with the government.
   */
  tdsAmount?: number;
  tdsRate?: number;
  /** Section the TDS was cut under, e.g. "194C". */
  tdsSection?: string;
  /** Taxable value (GST left out) the TDS was worked on, paise. */
  tdsBase?: number;
  /** Finance ticked this TDS as deposited with the government. */
  tdsDeposited?: boolean;
  tdsDepositedAt?: Date | null;
  /** Challan (CIN / BSR + serial) the TDS was deposited with. */
  tdsChallanNo?: string;
  tdsDepositedBy?: Types.ObjectId | null;
  paidAt: Date;
  method: PaymentOutMethod;
  category: PaymentOutCategory;
  transactionId?: string;
  vendorInvoice?: string;
  notes?: string;
  recordedBy: Types.ObjectId;
  recordedAt: Date;
  reconciled: boolean;
  reconciledAt?: Date | null;
  reconciledBy?: Types.ObjectId | null;
  attachments?: string[];
}

const paymentOutSchema = new Schema<IPaymentOut>(
  {
    campaignId: {
      type: Schema.Types.ObjectId,
      ref: 'Campaign',
      default: null,
      index: true,
    },
    vendorId: {
      type: Schema.Types.ObjectId,
      ref: 'Vendor',
      required: true,
      index: true,
    },
    poId: {
      type: Schema.Types.ObjectId,
      ref: 'PurchaseOrder',
      default: null,
      index: true,
    },
    partyKey: {
      type: String,
      default: null,
      index: true,
    },
    allocations: {
      type: [
        new Schema(
          {
            poId: { type: Schema.Types.ObjectId, ref: 'PurchaseOrder', required: true },
            campaignId: { type: Schema.Types.ObjectId, ref: 'Campaign', default: null },
            amount: { type: Number, required: true, min: 1 },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    amount: {
      type: Number,
      required: true,
      min: 1,
    },
    tdsAmount: { type: Number, default: 0, min: 0 },
    tdsRate: { type: Number, default: 0, min: 0, max: 100 },
    tdsSection: { type: String, trim: true, default: '', maxlength: 40 },
    tdsBase: { type: Number, default: 0, min: 0 },
    tdsDeposited: { type: Boolean, default: false },
    tdsDepositedAt: { type: Date, default: null },
    tdsChallanNo: { type: String, trim: true, default: '', maxlength: 60 },
    tdsDepositedBy: { type: Schema.Types.ObjectId, ref: 'Employee', default: null },
    paidAt: {
      type: Date,
      required: true,
      index: true,
    },
    method: {
      type: String,
      enum: PAYMENT_OUT_METHODS,
      required: true,
    },
    category: {
      type: String,
      enum: PAYMENT_OUT_CATEGORIES,
      required: true,
      index: true,
    },
    transactionId: {
      type: String,
      trim: true,
      default: '',
    },
    vendorInvoice: {
      type: String,
      trim: true,
      default: '',
    },
    notes: {
      type: String,
      trim: true,
      default: '',
    },
    recordedBy: {
      type: Schema.Types.ObjectId,
      ref: 'Employee',
      required: true,
    },
    recordedAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    reconciled: {
      type: Boolean,
      default: false,
      index: true,
    },
    reconciledAt: {
      type: Date,
      default: null,
    },
    reconciledBy: {
      type: Schema.Types.ObjectId,
      ref: 'Employee',
      default: null,
    },
    attachments: {
      type: [String],
      default: [],
    },
  },
  { timestamps: true }
);

paymentOutSchema.plugin(basePlugin);

paymentOutSchema.index({ campaignId: 1, paidAt: -1 });
paymentOutSchema.index({ vendorId: 1, paidAt: -1 });
paymentOutSchema.index({ category: 1, paidAt: -1 });
paymentOutSchema.index({ 'allocations.poId': 1 });
paymentOutSchema.index({ 'allocations.campaignId': 1 });
// The Payments list: newest first, page by page.
paymentOutSchema.index({ deletedAt: 1, paidAt: -1, createdAt: -1, _id: -1 });

export const PaymentOut =
  (mongoose.models.PaymentOut as mongoose.Model<IPaymentOut>) ??
  mongoose.model<IPaymentOut>('PaymentOut', paymentOutSchema);
