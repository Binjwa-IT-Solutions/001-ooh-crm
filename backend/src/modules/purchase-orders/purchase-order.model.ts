import mongoose, { Schema } from "mongoose";
import { basePlugin, type BaseDocument } from "../../core/db/basePlugin.js";

export type PurchaseOrderStatus =
  | "Draft"
  | "Issued"
  | "Accepted"
  | "Cancelled";

/**
 * A Purchase Order turns into a Purchase Invoice in place (like Proforma → Sales Invoice):
 * same record, payments and lines, but it leaves the PO list and gets an MO-PI- number.
 */
export type PurchaseDocumentType = "purchase_order" | "purchase_invoice";

export interface IPurchaseOrderLineItem {
  siteId?: mongoose.Types.ObjectId;
  city?: string;
  spaceType?: string;
  from?: Date;
  to?: Date;
  negotiatedRatePerDay?: number;
  days?: number;
  /** Rupees, after discount, before tax. */
  amount?: number;

  // Invoice-style line (Add Item popup), all money in rupees
  item?: string;
  description?: string;
  hsn?: string;
  qty?: number;
  rate?: number;
  discount?: number;
  /** Tax rate in % (e.g. 18). GST is split CGST + SGST; IGST is one rate. */
  tax?: number;
  taxType?: "GST" | "IGST";
  /** The Add Item card as entered (size, duration, discount %…), for editing again. */
  site?: Record<string, unknown> | null;
}

export interface IPurchaseOrderBankDetails {
  bankName?: string;
  personName?: string;
  accountNumber?: string;
  ifsc?: string;
  branch?: string;
}

/** One line of a PO's / Purchase Invoice's audit trail. */
export interface IPurchaseOrderHistoryEntry {
  modifiedBy?: mongoose.Types.ObjectId | null;
  /** Saved with the entry so the trail reads the same after the user is renamed or removed. */
  modifiedByName?: string;
  modifiedAt: Date;
  changesSummary: string;
  note?: string;
}

export interface IPurchaseOrder extends BaseDocument {
  poNumber: string;
  documentType: PurchaseDocumentType;
  /** MO-PI-YYYY-NNNN, set when converted to a Purchase Invoice. */
  purchaseInvoiceNumber?: string;
  purchaseInvoiceDate?: Date;
  /** The vendor's own bill number, if given at conversion. */
  vendorInvoiceNumber?: string;
  convertedAt?: Date;
  convertedBy?: mongoose.Types.ObjectId;
  pricingId?: string;
  campaignId?: mongoose.Types.ObjectId | null;
  vendorId: mongoose.Types.ObjectId;

  city?: string;
  spaceType?: string;
  cardRate?: number;
  negotiatedRate?: number;
  discountGiven?: number;
  discountPercent?: number;
  companyCostPrice?: number;
  companySellingPrice?: number;
  profitPerUnit?: number;
  profitMarginPercent?: number;
  durationDays?: number;
  validityFrom?: Date;
  validityTo?: Date;
  negotiationRounds?: number;
  negotiationNotes?: string;
  approvedBy?: string;

  poDate?: Date;
  placeOfSupply?: string;
  campaignName?: string;
  vendorName?: string;
  vendorAddress?: string;
  vendorGstin?: string;

  /** "Bill From": copied from Company settings when the PO is saved (not user-editable). */
  companyName?: string;
  companyAddress?: string;
  companyGstin?: string;
  companyPan?: string;
  companyEmail?: string;
  companyPhone?: string;

  bankDetails?: IPurchaseOrderBankDetails | null;
  termsAndConditions?: string[];

  lineItems: IPurchaseOrderLineItem[];
  /** Rupees: sum of line amounts (after discount, before tax). */
  subtotal?: number;
  /** Rupees: total tax (CGST + SGST + IGST). */
  gstAmount?: number;
  /** Rupees, ±: rounding to the whole rupee (or typed), added to subtotal + tax. */
  roundOff?: number;
  /** Rupees: subtotal + tax + round off. */
  totalAmount: number;
  status: PurchaseOrderStatus;
  issuedAt?: Date;
  pdfKey?: string;
  /** Audit trail: created, edited, issued, converted, cancelled, payments. Newest last. */
  editHistory?: IPurchaseOrderHistoryEntry[];
}

const historyEntrySchema = new Schema<IPurchaseOrderHistoryEntry>(
  {
    modifiedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    modifiedByName: { type: String, trim: true, default: "" },
    modifiedAt: { type: Date, default: Date.now },
    changesSummary: { type: String, required: true },
    note: { type: String, default: "" },
  },
  { _id: false },
);

const lineItemSchema = new Schema<IPurchaseOrderLineItem>(
  {
    siteId: {
      type: Schema.Types.ObjectId,
      ref: "Site",
      required: false,
    },

    city: {
      type: String,
      trim: true,
    },

    spaceType: {
      type: String,
      trim: true,
    },

    from: {
      type: Date,
    },

    to: {
      type: Date,
    },

    negotiatedRatePerDay: {
      type: Number,
      default: 0,
      min: 0,
    },

    days: {
      type: Number,
      default: 1,
      min: 1,
    },

    amount: {
      type: Number,
      default: 0,
      min: 0,
    },

    item: { type: String, trim: true, default: "" },
    description: { type: String, trim: true, default: "" },
    hsn: { type: String, trim: true, default: "" },
    qty: { type: Number, default: 1, min: 0 },
    rate: { type: Number, default: 0, min: 0 },
    discount: { type: Number, default: 0, min: 0 },
    tax: { type: Number, default: 0, min: 0 },
    taxType: { type: String, enum: ["GST", "IGST"], default: "GST" },
    site: { type: Schema.Types.Mixed, default: null },
  },
  {
    _id: false,
  },
);

const bankDetailsSchema = new Schema<IPurchaseOrderBankDetails>(
  {
    bankName: { type: String, trim: true, default: "" },
    personName: { type: String, trim: true, default: "" },
    accountNumber: { type: String, trim: true, default: "" },
    ifsc: { type: String, trim: true, uppercase: true, default: "" },
    branch: { type: String, trim: true, default: "" },
  },
  { _id: false },
);

const purchaseOrderSchema = new Schema<IPurchaseOrder>(
  {
    poNumber: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
    },

    pricingId: {
      type: String,
      index: true,
      trim: true,
    },

    documentType: {
      type: String,
      enum: ["purchase_order", "purchase_invoice"],
      default: "purchase_order",
      index: true,
    },
    purchaseInvoiceNumber: { type: String, trim: true, unique: true, sparse: true },
    purchaseInvoiceDate: { type: Date },
    vendorInvoiceNumber: { type: String, trim: true, default: "" },
    convertedAt: { type: Date },
    editHistory: { type: [historyEntrySchema], default: [] },
    convertedBy: { type: Schema.Types.ObjectId, ref: "User" },

    campaignId: {
      type: Schema.Types.ObjectId,
      ref: "Campaign",
      index: true,
      default: null,
    },

    vendorId: {
      type: Schema.Types.ObjectId,
      required: true,
      ref: "Vendor",
      index: true,
    },

    city: {
      type: String,
      trim: true,
      default: "",
    },

    spaceType: {
      type: String,
      trim: true,
      default: "Billboard",
    },

    cardRate: {
      type: Number,
      default: 0,
      min: 0,
    },

    negotiatedRate: {
      type: Number,
      default: 0,
      min: 0,
    },

    discountGiven: {
      type: Number,
      default: 0,
    },

    discountPercent: {
      type: Number,
      default: 0,
    },

    companyCostPrice: {
      type: Number,
      default: 0,
      min: 0,
    },

    companySellingPrice: {
      type: Number,
      default: 0,
      min: 0,
    },

    profitPerUnit: {
      type: Number,
      default: 0,
    },

    profitMarginPercent: {
      type: Number,
      default: 0,
    },

    durationDays: {
      type: Number,
      default: 30,
      min: 1,
    },

    validityFrom: {
      type: Date,
    },

    validityTo: {
      type: Date,
    },

    negotiationRounds: {
      type: Number,
      default: 1,
      min: 1,
    },

    negotiationNotes: {
      type: String,
      trim: true,
      default: "",
    },

    approvedBy: {
      type: String,
      trim: true,
      default: "",
    },

    poDate: { type: Date },
    placeOfSupply: { type: String, trim: true, default: "" },
    campaignName: { type: String, trim: true, default: "" },
    vendorName: { type: String, trim: true, default: "" },
    vendorAddress: { type: String, trim: true, default: "" },
    vendorGstin: { type: String, trim: true, uppercase: true, default: "" },

    companyName: { type: String, trim: true, default: "" },
    companyAddress: { type: String, trim: true, default: "" },
    companyGstin: { type: String, trim: true, default: "" },
    companyPan: { type: String, trim: true, default: "" },
    companyEmail: { type: String, trim: true, default: "" },
    companyPhone: { type: String, trim: true, default: "" },

    bankDetails: { type: bankDetailsSchema, default: null },
    termsAndConditions: { type: [String], default: [] },

    lineItems: {
      type: [lineItemSchema],
      default: [],
    },

    subtotal: { type: Number, default: 0, min: 0 },
    gstAmount: { type: Number, default: 0, min: 0 },
    roundOff: { type: Number, default: 0 },

    totalAmount: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },

    status: {
      type: String,
      enum: [
        "Draft",
        "Issued",
        "Accepted",
        "Cancelled",
      ],
      default: "Draft",
      index: true,
    },

    issuedAt: {
      type: Date,
    },

    pdfKey: {
      type: String,
      trim: true,
    },
  },
  {
    timestamps: true,
  },
);

purchaseOrderSchema.plugin(basePlugin);

export const PurchaseOrder = mongoose.model<IPurchaseOrder>(
  "PurchaseOrder",
  purchaseOrderSchema,
);