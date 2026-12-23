import mongoose, { Schema, Types } from 'mongoose';
import { basePlugin, type BaseDocument } from '../../../core/db/basePlugin.js';

export const PAYMENT_IN_METHODS = [
  'bank_transfer',
  'cheque',
  'cash',
  'upi',
  'credit_card',
] as const;

export type PaymentInMethod = (typeof PAYMENT_IN_METHODS)[number];

/** The part of a payment applied to one sales invoice (paise). */
export interface IPaymentInAllocation {
  invoiceId: Types.ObjectId;
  campaignId?: Types.ObjectId | null;
  amount: number;
}

export interface IPaymentIn extends BaseDocument {
  /** null for a payment on an invoice that has no campaign. */
  campaignId: Types.ObjectId | null;
  clientId?: Types.ObjectId | null;
  /** First invoice this payment pays (kept for older screens; totals use `allocations`). */
  invoiceId?: Types.ObjectId | null;
  /**
   * The client this payment is from, as the ledger keys it (`c:<partyId>` or
   * `c:name:<name>`). Set = the payment is spread over the party's invoices, oldest first.
   */
  partyKey?: string | null;
  partyName?: string;
  /** Invoices this payment pays, oldest first. amount − Σ allocations = advance. */
  allocations?: IPaymentInAllocation[];
  /** Amount that reached the bank, in integer paise (e.g. ₹50,000.00 = 5000000). */
  amount: number;
  /**
   * TDS the client deducted before paying (paise). The bills are settled by
   * `amount + tdsAmount`; the TDS is a receivable to match with Form 26AS / AIS.
   */
  tdsAmount?: number;
  /** The TDS % chosen (informational, 0 = no TDS). */
  tdsRate?: number;
  /** Taxable value (GST left out) the TDS was worked on, paise. */
  tdsBase?: number;
  /** Finance ticked this TDS as seen in Form 26AS / AIS. */
  tdsMatched?: boolean;
  tdsMatchedAt?: Date | null;
  tdsMatchedBy?: Types.ObjectId | null;
  receivedAt: Date;
  method: PaymentInMethod;
  transactionId?: string;
  notes?: string;
  recordedBy: Types.ObjectId;
  recordedAt: Date;
  reconciled: boolean;
  reconciledAt?: Date | null;
  reconciledBy?: Types.ObjectId | null;
  attachments?: string[];
}

const paymentInSchema = new Schema<IPaymentIn>(
  {
    campaignId: {
      type: Schema.Types.ObjectId,
      ref: 'Campaign',
      default: null,
      index: true,
    },
    clientId: {
      type: Schema.Types.ObjectId,
      ref: 'Lead',
      default: null,
    },
    invoiceId: {
      type: Schema.Types.ObjectId,
      ref: 'Invoice',
      default: null,
      index: true,
    },
    partyKey: {
      type: String,
      default: null,
      index: true,
    },
    partyName: {
      type: String,
      trim: true,
      default: '',
    },
    allocations: {
      type: [
        new Schema(
          {
            invoiceId: { type: Schema.Types.ObjectId, ref: 'Invoice', required: true },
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
    tdsBase: { type: Number, default: 0, min: 0 },
    tdsMatched: { type: Boolean, default: false },
    tdsMatchedAt: { type: Date, default: null },
    tdsMatchedBy: { type: Schema.Types.ObjectId, ref: 'Employee', default: null },
    receivedAt: {
      type: Date,
      required: true,
      index: true,
    },
    method: {
      type: String,
      enum: PAYMENT_IN_METHODS,
      required: true,
    },
    transactionId: {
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

paymentInSchema.plugin(basePlugin);

paymentInSchema.index({ campaignId: 1, recordedAt: -1 });
paymentInSchema.index({ campaignId: 1, receivedAt: -1 });
paymentInSchema.index({ 'allocations.invoiceId': 1 });
paymentInSchema.index({ 'allocations.campaignId': 1 });
// The Payments list: newest first, page by page.
paymentInSchema.index({ deletedAt: 1, receivedAt: -1, createdAt: -1, _id: -1 });

export const PaymentIn =
  (mongoose.models.PaymentIn as mongoose.Model<IPaymentIn>) ??
  mongoose.model<IPaymentIn>('PaymentIn', paymentInSchema);
