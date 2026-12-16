import { PAYMENT_OUT_CATEGORIES, PAYMENT_OUT_METHODS } from "../finance/models/paymentOut.model.js";
import { z } from "zod";

const objectIdSchema = z
  .string()
  .min(1, "ID is required")
  .refine(
    (value) => /^[0-9a-fA-F]{24}$/.test(value),
    "Invalid ID",
  );

const lineItemSchema = z.object({
  siteId: objectIdSchema.optional(),
  city: z.string().trim().optional(),
  spaceType: z.string().trim().optional(),
  from: z
    .string()
    .optional()
    .refine(
      (value) => !value || !Number.isNaN(Date.parse(value)),
      "Invalid from date",
    ),
  to: z
    .string()
    .optional()
    .refine(
      (value) => !value || !Number.isNaN(Date.parse(value)),
      "Invalid to date",
    ),
  negotiatedRatePerDay: z
    .number()
    .min(0, "Rate cannot be negative")
    .optional(),
  days: z.number().min(1).optional(),
  amount: z.number().min(0).optional(),

  // Invoice-style line (Add Item popup). Money in rupees.
  item: z.string().trim().max(200).optional(),
  description: z.string().trim().max(500).optional(),
  hsn: z.string().trim().max(20).optional().default(""),
  qty: z.number().min(0).optional(),
  rate: z.number().min(0).optional(),
  discount: z.number().min(0).optional(),
  tax: z.number().min(0).max(100).optional(),
  taxType: z.enum(["GST", "IGST"]).optional().default("GST"),
  site: z.record(z.unknown()).nullable().optional(),
});

const bankDetailsSchema = z
  .object({
    bankName: z.string().trim().max(120).optional().default(""),
    personName: z.string().trim().max(120).optional().default(""),
    accountNumber: z.string().trim().max(40).optional().default(""),
    ifsc: z.string().trim().max(20).optional().default(""),
    branch: z.string().trim().max(120).optional().default(""),
  })
  .nullable()
  .optional();

/** Fields the PO form sends besides the pricing ones. "Bill From" is never taken from the client. */
const documentFields = {
  poDate: z
    .string()
    .optional()
    .refine((v) => !v || !Number.isNaN(Date.parse(v)), "Invalid PO date"),
  placeOfSupply: z.string().trim().max(120).optional(),
  vendorAddress: z.string().trim().max(500).optional(),
  vendorGstin: z.string().trim().max(20).optional(),
  bankDetails: bankDetailsSchema,
  termsAndConditions: z.array(z.string().trim().max(500)).max(30).optional(),
  /** The vendor's own bill number (Purchase Invoices). */
  vendorInvoiceNumber: z.string().trim().max(60).optional(),
  /** Rupees, ±: added to subtotal + tax (Round Off). */
  roundOff: z.number().min(-1000).max(1000).optional(),
};

/**
 * A campaign typed in the PO form that doesn't exist yet: it is created with the
 * PO, recorded as created by the person saving it.
 */
const newCampaignSchema = z
  .object({
    name: z.string().trim().min(2, "Campaign name is required").max(150),
    clientName: z.string().trim().min(2, "Client name is required").max(150),
    city: z.string().trim().min(2, "City is required").max(80),
    state: z.string().trim().max(80).optional().default(""),
    startDate: z.coerce.date({ invalid_type_error: "Start date is required" }),
    endDate: z.coerce.date({ invalid_type_error: "End date is required" }),
  })
  .refine((c) => c.endDate > c.startDate, {
    message: "End date must be after start date",
    path: ["endDate"],
  });

export const createPurchaseOrderSchema = z.object({
  pricingId: z.string().trim().optional(),
  vendorId: objectIdSchema,
  campaignId: objectIdSchema.optional().nullable(),

  city: z.string().trim().optional(),
  spaceType: z.string().trim().optional(),

  cardRate: z.number().min(0).optional(),
  negotiatedRate: z.number().min(0).optional(),
  discountGiven: z.number().optional(),
  discountPercent: z.number().optional(),

  companyCostPrice: z.number().min(0).optional(),
  companySellingPrice: z.number().min(0).optional(),
  profitPerUnit: z.number().optional(),
  profitMarginPercent: z.number().optional(),

  durationDays: z.number().min(1).optional(),
  validityFrom: z.string().optional(),
  validityTo: z.string().optional(),

  negotiationRounds: z.number().min(1).optional(),
  negotiationNotes: z.string().trim().optional(),
  approvedBy: z.string().trim().optional(),

  totalAmount: z.number().min(0).optional(),
  lineItems: z.array(lineItemSchema).optional(),

  ...documentFields,
  newCampaign: newCampaignSchema.optional(),
  /** "purchase_invoice" = created straight from the Purchase Invoices page (no PO first). */
  documentType: z.enum(["purchase_order", "purchase_invoice"]).optional(),
});

export const updatePurchaseOrderSchema = z.object({
  pricingId: z.string().trim().optional(),
  vendorId: objectIdSchema.optional(),
  campaignId: objectIdSchema.optional().nullable(),

  city: z.string().trim().optional(),
  spaceType: z.string().trim().optional(),

  cardRate: z.number().min(0).optional(),
  negotiatedRate: z.number().min(0).optional(),
  discountGiven: z.number().optional(),
  discountPercent: z.number().optional(),

  companyCostPrice: z.number().min(0).optional(),
  companySellingPrice: z.number().min(0).optional(),
  profitPerUnit: z.number().optional(),
  profitMarginPercent: z.number().optional(),

  durationDays: z.number().min(1).optional(),
  validityFrom: z.string().optional(),
  validityTo: z.string().optional(),

  negotiationRounds: z.number().min(1).optional(),
  negotiationNotes: z.string().trim().optional(),
  approvedBy: z.string().trim().optional(),

  totalAmount: z.number().min(0).optional(),
  status: z
    .enum(["Draft", "Issued", "Accepted", "Cancelled"])
    .optional(),
  lineItems: z.array(lineItemSchema).optional(),

  ...documentFields,
  newCampaign: newCampaignSchema.optional(),
});

export const purchaseOrderListQuerySchema = z.object({
  search: z.string().trim().optional(),
  status: z
    .enum(["Draft", "Issued", "Accepted", "Cancelled"])
    .optional(),
  campaignId: z.string().trim().optional(),
  vendorId: z.string().trim().optional(),
  city: z.string().trim().optional(),
  /** Leave out for both kinds. */
  documentType: z.enum(["purchase_order", "purchase_invoice"]).optional(),
});

/** "Convert to Purchase Invoice": both fields optional. */
export const convertToPurchaseInvoiceSchema = z.object({
  vendorInvoiceNumber: z.string().trim().max(60).optional(),
  invoiceDate: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || !Number.isNaN(new Date(v).getTime()), "Invalid invoice date"),
});

export type ConvertToPurchaseInvoiceInput = z.infer<typeof convertToPurchaseInvoiceSchema>;

/** A payment to the vendor against a PO. Rupees; saved as a Vendor Payment. */
export const recordPOPaymentSchema = z.object({
  amount: z.coerce.number().positive("Enter the amount paid").max(1e10),
  paidAt: z.coerce.date({ invalid_type_error: "Enter the payment date" }),
  method: z.enum(PAYMENT_OUT_METHODS, {
    errorMap: () => ({ message: "Choose how it was paid" }),
  }),
  /** Expense category on the Vendor Payment; media cost when left out. */
  category: z.enum(PAYMENT_OUT_CATEGORIES).optional(),
  transactionId: z.string().trim().max(100).optional(),
  vendorInvoice: z.string().trim().max(100).optional(),
  notes: z.string().trim().max(500).optional(),
});

export type RecordPOPaymentInput = z.infer<typeof recordPOPaymentSchema>;

export type CreatePurchaseOrderInput =
  z.infer<typeof createPurchaseOrderSchema>;

export type UpdatePurchaseOrderInput =
  z.infer<typeof updatePurchaseOrderSchema>;

export type PurchaseOrderListQuery =
  z.infer<typeof purchaseOrderListQuerySchema>;