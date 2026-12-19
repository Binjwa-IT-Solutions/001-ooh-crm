export type PurchaseOrderStatus =
  | "Draft"
  | "Issued"
  | "Accepted"
  | "Cancelled";

export interface PurchaseOrderLineItem {
  _id?: string;
  siteId?: string;
  city?: string;
  spaceType?: string;
  from?: string;
  to?: string;
  ratePerDay?: number;
  negotiatedRatePerDay?: number;
  days?: number;
  amount?: number;

  item?: string;
  service?: string;
  description?: string;
  hsn?: string;
  qty?: number;
  unit?: string;
  rate?: number;
  discount?: number;
  tax?: number;
  taxType?: "GST" | "IGST";
  /** The Add Item card as entered, for editing again. */
  site?: Record<string, unknown> | null;
}

/** A campaign typed in the PO form that doesn't exist yet (created with the PO). */
export interface NewCampaignInput {
  name: string;
  clientName: string;
  city: string;
  state?: string;
  startDate: string;
  endDate: string;
}

export interface BankDetails {
  bankName?: string;
  personName?: string;
  accountNumber?: string;
  ifsc?: string;
  branch?: string;
}

export interface CompanyProfile {
  companyName?: string;
  companyAddress?: string;
  companyGstin?: string;
  companyEmail?: string;
  companyPhone?: string;
}

/** A PO becomes a Purchase Invoice in place (like Proforma → Sales Invoice). */
export type PurchaseDocumentType = "purchase_order" | "purchase_invoice";

export function isPurchaseInvoice(order: Pick<PurchaseOrder, "documentType"> | null | undefined): boolean {
  return order?.documentType === "purchase_invoice";
}

/** MO-PI-… once converted, else the PO number. */
export function purchaseDocNumber(order: Pick<PurchaseOrder, "documentType" | "purchaseInvoiceNumber" | "poNumber">): string {
  return (isPurchaseInvoice(order) && order.purchaseInvoiceNumber) || order.poNumber;
}

export interface PurchaseOrder {
  _id: string;
  poNumber: string;
  documentType?: PurchaseDocumentType;
  purchaseInvoiceNumber?: string;
  purchaseInvoiceDate?: string;
  /** The vendor's own bill number. */
  vendorInvoiceNumber?: string;
  convertedAt?: string;
  pricingId?: string;
  campaignId?:
    | string
    | null
    | {
        _id: string;
        name: string;
        campaignCode?: string;
        city?: string;
        startDate?: string;
        endDate?: string;
        status?: string;
      };
  campaignName?: string;
  vendorId?:
    | string
    | {
        _id: string;
        name: string;
        state?: string;
        city?: string;
        address?: string;
        gstin?: string;
        status?: string;
        contactPerson?: string;
        mobile?: string;
        email?: string;
      };
  vendorName?: string;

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
  validityFrom?: string;
  validityTo?: string;
  negotiationRounds?: number;
  negotiationNotes?: string;
  approvedBy?: string;

  poDate?: string;
  placeOfSupply?: string;
  vendorAddress?: string;
  vendorGstin?: string;
  subtotal?: number;
  gstRate?: number;
  gstAmount?: number;
  /** Rupees, ±: Round Off added to subtotal + tax. */
  roundOff?: number;
  companyName?: string;
  companyAddress?: string;
  companyGstin?: string;
  companyEmail?: string;
  companyPhone?: string;
  companyPan?: string;
  notes?: string;
  termsAndConditions?: string[];
  bankDetails?: BankDetails | null;

  // Payment Tracking
  paymentTerms?: string;
  dueDate?: string;
  paymentMethod?: string;
  gstApplicable?: boolean;
  accountsStatus?: string;
  accountsComments?: string;
  invoiceNumber?: string;
  invoiceDate?: string;
  paymentStatus?: "Pending" | "Partial" | "Paid";
  /** Rupees, worked out from the Vendor Payments linked to this PO. */
  paidAmount?: number;
  balanceAmount?: number;
  paymentDate?: string;
  createdBy?: string | { _id: string; name?: string; email?: string } | null;

  lineItems: PurchaseOrderLineItem[];
  totalAmount: number;
  status: PurchaseOrderStatus;
  issuedAt?: string;
  pdfKey?: string;
  /** Audit trail (newest last). */
  editHistory?: {
    modifiedBy?: string | null;
    modifiedByName?: string;
    modifiedAt: string;
    changesSummary: string;
    note?: string;
  }[];
  createdAt?: string;
  updatedAt?: string;
}

export interface PurchaseOrderFormData {
  /** "purchase_invoice" on create = a Purchase Invoice straight away, no PO first. */
  documentType?: PurchaseDocumentType;
  vendorInvoiceNumber?: string;
  poNumber?: string;
  pricingId?: string;
  vendorId?: string;
  vendorName?: string;
  campaignId?: string;
  campaignName?: string;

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
  validityFrom?: string;
  validityTo?: string;

  negotiationRounds?: number;
  negotiationNotes?: string;
  approvedBy?: string;

  poDate?: string;
  placeOfSupply?: string;
  vendorAddress?: string;
  vendorGstin?: string;
  subtotal?: number;
  gstRate?: number;
  gstAmount?: number;
  /** Rupees, ±: Round Off added to subtotal + tax. */
  roundOff?: number;
  companyName?: string;
  companyAddress?: string;
  companyGstin?: string;
  companyEmail?: string;
  companyPhone?: string;
  notes?: string;
  termsAndConditions?: string[];
  bankDetails?: BankDetails | null;
  status?: PurchaseOrderStatus;
  newCampaign?: NewCampaignInput;

  totalAmount?: number;
  lineItems?: PurchaseOrderLineItem[];
}

export interface PaymentTrackingData {
  invoiceNumber?: string;
  invoiceDate?: string;
  paidAmount?: number;
  paymentDate?: string;
  paymentTerms?: string;
  dueDate?: string;
  paymentMethod?: string;
  gstApplicable?: boolean;
  accountsStatus?: string;
  accountsComments?: string;
}

export interface CampaignOption {
  _id: string;
  name: string;
  campaignCode?: string;
  city?: string;
  status?: string;
  startDate?: string;
  endDate?: string;
  state?: string;
  clientName?: string;
}

export interface VendorOption {
  _id: string;
  name: string;
  state?: string;
  city?: string;
  address?: string;
  gstin?: string;
  status?: string;
  contactPerson?: string;
  mobile?: string;
}

export interface PurchaseOrderFilters {
  search?: string;
  status?: string;
  campaignId?: string;
  vendorId?: string;
  city?: string;
  /** Leave out for both kinds. */
  documentType?: PurchaseDocumentType;
}

export interface ConvertToPurchaseInvoiceInput {
  vendorInvoiceNumber?: string;
  /** yyyy-mm-dd */
  invoiceDate?: string;
}

export interface PurchaseOrdersResponse {
  data: PurchaseOrder[];
  message?: string;
}

export interface PurchaseOrderResponse {
  data: PurchaseOrder;
  message?: string;
}
export type POPaymentMethod = "bank_transfer" | "cheque" | "cash" | "upi" | "credit_card";

/** A payment made to the vendor against a PO (a Vendor Payment). Rupees. */
export interface POPayment {
  _id: string;
  /** Part of the payment applied to this purchase invoice (rupees). */
  amount: number;
  /** The whole payment, when it was spread over several purchase invoices (rupees). */
  paymentTotal?: number;
  paidAt: string;
  method: POPaymentMethod;
  transactionId?: string;
  vendorInvoice?: string;
  notes?: string;
  reconciled?: boolean;
  recordedByName?: string;
  createdAt?: string;
}

export interface RecordPOPaymentInput {
  amount: number;
  paidAt: string;
  method: POPaymentMethod;
  /** Vendor Payment expense category; media cost when left out. */
  category?: "media_cost" | "production_cost" | "logistics" | "other";
  transactionId?: string;
  vendorInvoice?: string;
  notes?: string;
}