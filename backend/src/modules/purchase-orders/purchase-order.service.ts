import type { Request } from "express";
import mongoose from "mongoose";

import {
  PurchaseOrder,
  type IPurchaseOrderLineItem,
  type IPurchaseOrderHistoryEntry,
} from "./purchase-order.model.js";
import { Vendor } from "../vendors/vendor.model.js";
import Campaign from "../campaigns/campaign.model.js";

import type {
  CreatePurchaseOrderInput,
  UpdatePurchaseOrderInput,
  PurchaseOrderListQuery,
  RecordPOPaymentInput,
  ConvertToPurchaseInvoiceInput,
} from "./purchase-order.validator.js";

import { findActiveVendorById } from "../vendors/vendor.service.js";
import { CampaignStatus } from "../campaigns/campaign.model.js";
import { generateCampaignCode } from "../campaigns/campaign.service.js";
import { getCompanyProfile } from "../settings/company-profile.js";
import { getSitesByIds } from "../sites/site.service.js";
import { PaymentOut } from "../finance/models/paymentOut.model.js";
import { paymentOutService } from "../finance/services/paymentOut.service.js";
import { reallocateVendor, sumPaidByBill } from "../finance/services/allocation.service.js";
import { ConflictError, NotFoundError, ValidationError } from "../../core/errors/index.js";

type RequestContext = NonNullable<Request["ctx"]>;

/* =========================================================
   HELPERS
========================================================= */

function getUserId(
  ctx: RequestContext,
): mongoose.Types.ObjectId | undefined {
  const userId = ctx.user?.id;

  if (!userId || !mongoose.isValidObjectId(userId)) {
    return undefined;
  }

  return new mongoose.Types.ObjectId(userId);
}

/** Adds a line to the audit trail (shown by the Audit Trail button on the Invoices page). */
function logHistory(
  doc: { editHistory?: IPurchaseOrderHistoryEntry[] },
  ctx: RequestContext,
  changesSummary: string,
  note = "",
) {
  doc.editHistory = doc.editHistory ?? [];
  doc.editHistory.push({
    modifiedBy: getUserId(ctx) ?? null,
    modifiedByName: ctx.user?.name ?? "",
    modifiedAt: new Date(),
    changesSummary,
    note,
  });
}

/** Same as logHistory, for when the document isn't loaded for saving. */
async function pushHistory(id: string, ctx: RequestContext, changesSummary: string, note = "") {
  await PurchaseOrder.updateOne(
    { _id: id },
    {
      $push: {
        editHistory: {
          modifiedBy: getUserId(ctx) ?? null,
          modifiedByName: ctx.user?.name ?? "",
          modifiedAt: new Date(),
          changesSummary,
          note,
        },
      },
    },
  );
}

const docLabel = (doc: { documentType?: string }) =>
  doc.documentType === "purchase_invoice" ? "Purchase Invoice" : "Purchase Order";

const rupeeText = (n: number | undefined) => `₹${(Number(n) || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

function calculateDays(
  from: Date,
  to: Date,
): number {
  const start = new Date(from);
  const end = new Date(to);

  if (Number.isNaN(start.getTime())) {
    throw new Error("Invalid from date");
  }

  if (Number.isNaN(end.getTime())) {
    throw new Error("Invalid to date");
  }

  if (end < start) {
    throw new Error(
      "To date cannot be before from date",
    );
  }

  return (
    Math.floor(
      (end.getTime() - start.getTime()) /
        86400000,
    ) + 1
  );
}

const round2 = (n: number) => Math.round(n * 100) / 100;

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function buildLineItems(
  items?: CreatePurchaseOrderInput["lineItems"],
): IPurchaseOrderLineItem[] {
  if (!items || items.length === 0) {
    return [];
  }

  return items.map((item) => {
    const from = item.from ? new Date(item.from) : undefined;
    const to = item.to ? new Date(item.to) : undefined;

    let days = item.days || 1;
    if (from && to && !Number.isNaN(from.getTime()) && !Number.isNaN(to.getTime())) {
      days = calculateDays(from, to);
    }

    const base = {
      siteId: item.siteId && mongoose.isValidObjectId(item.siteId)
        ? new mongoose.Types.ObjectId(item.siteId)
        : undefined,
      city: item.city,
      spaceType: item.spaceType,
      from,
      to,
      days,
    };

    // Invoice-style line (Add Item popup): qty × rate − discount, taxed per line.
    if (item.rate !== undefined) {
      const qty = item.qty ?? 1;
      const rate = item.rate;
      const discount = item.discount ?? 0;
      return {
        ...base,
        item: item.item ?? "",
        description: item.description ?? "",
        hsn: item.hsn ?? "",
        qty,
        rate,
        discount,
        tax: item.tax ?? 0,
        taxType: item.taxType ?? "GST",
        site: item.site ?? null,
        negotiatedRatePerDay: days > 0 ? round2(rate / days) : rate,
        amount: round2(Math.max(0, qty * rate - discount)),
      };
    }

    // Legacy pricing line (rate per day × days), untaxed.
    const rate = Number(item.negotiatedRatePerDay) || 0;
    return {
      ...base,
      negotiatedRatePerDay: rate,
      amount: item.amount ?? rate * days,
    };
  });
}

/** Rupee totals. GST lines split CGST / SGST in half (odd paisa to SGST); IGST is one rate. */
export function purchaseOrderTotals(items: IPurchaseOrderLineItem[]) {
  let subtotal = 0;
  let tax = 0;
  for (const it of items) {
    const amount = it.amount || 0;
    subtotal += amount;
    tax += round2((amount * (it.tax || 0)) / 100);
  }
  subtotal = round2(subtotal);
  tax = round2(tax);
  return { subtotal, gstAmount: tax, totalAmount: round2(subtotal + tax) };
}

/** "Bill From" — always from Company settings, never from the request. */
async function companySnapshot() {
  const profile = await getCompanyProfile();
  return {
    companyName: profile.details.legalName || profile.name,
    companyAddress: profile.defaultOffice.addressLines.join("\n"),
    companyGstin: profile.details.gstin,
    companyPan: profile.details.pan,
    companyEmail: profile.details.email,
    companyPhone: profile.details.phone,
  };
}

/** A campaign typed in the PO form that doesn't exist yet, created by whoever saves the PO. */
async function createCampaignFromPO(
  input: NonNullable<CreatePurchaseOrderInput["newCampaign"]>,
  userId: mongoose.Types.ObjectId | undefined,
) {
  const existing = await Campaign.findOne({
    name: new RegExp(`^${escapeRegex(input.name)}$`, "i"),
    deletedAt: null,
  }).lean();
  if (existing) return existing;

  const campaign = await Campaign.create({
    campaignCode: await generateCampaignCode(),
    name: input.name,
    clientName: input.clientName,
    city: input.city,
    state: input.state ?? "",
    startDate: input.startDate,
    endDate: input.endDate,
    siteIds: [],
    contractedValue: 0,
    status: CampaignStatus.IN_PROGRESS_UI,
    createdBy: userId ?? null,
    updatedBy: userId ?? null,
  });
  return campaign.toObject();
}

/** Document fields the PO form sends (vendor snapshot, bank, terms…). */
function documentFields(input: CreatePurchaseOrderInput | UpdatePurchaseOrderInput) {
  const out: Record<string, unknown> = {};
  if (input.poDate !== undefined) out.poDate = input.poDate ? new Date(input.poDate) : undefined;
  if (input.placeOfSupply !== undefined) out.placeOfSupply = input.placeOfSupply;
  if (input.vendorAddress !== undefined) out.vendorAddress = input.vendorAddress;
  if (input.vendorGstin !== undefined) out.vendorGstin = input.vendorGstin;
  if (input.bankDetails !== undefined) out.bankDetails = input.bankDetails;
  if (input.termsAndConditions !== undefined) out.termsAndConditions = input.termsAndConditions;
  if (input.vendorInvoiceNumber !== undefined) out.vendorInvoiceNumber = input.vendorInvoiceNumber;
  if (input.roundOff !== undefined) out.roundOff = round2(input.roundOff);
  return out;
}

function calculateTotal(
  items: IPurchaseOrderLineItem[],
): number {
  return items.reduce(
    (total, item) =>
      total + (item.amount || 0),
    0,
  );
}

async function generatePONumber(): Promise<string> {
  const year = new Date().getFullYear();

  const count =
    await PurchaseOrder.countDocuments({
      poNumber: {
        $regex: `^MO-PO-${year}-`,
      },
    });

  return `MO-PO-${year}-${String(
    count + 1,
  ).padStart(4, "0")}`;
}

/* =========================================================
   LIST PURCHASE ORDERS
========================================================= */

export async function listPurchaseOrders(
  filters: PurchaseOrderListQuery = {},
) {
  // Deleted POs / Purchase Invoices are gone from every list.
  const query: Record<string, any> = { deletedAt: null };

  if (filters.status && filters.status.trim()) {
    query.status = filters.status.trim();
  }

  if (filters.campaignId && mongoose.isValidObjectId(filters.campaignId)) {
    query.campaignId = new mongoose.Types.ObjectId(filters.campaignId);
  }

  if (filters.vendorId && mongoose.isValidObjectId(filters.vendorId)) {
    query.vendorId = new mongoose.Types.ObjectId(filters.vendorId);
  }

  if (filters.city && filters.city.trim()) {
    query.city = { $regex: filters.city.trim(), $options: "i" };
  }

  // Older POs have no documentType: they are all purchase orders.
  if (filters.documentType === "purchase_invoice") {
    query.documentType = "purchase_invoice";
  } else if (filters.documentType === "purchase_order") {
    query.documentType = { $ne: "purchase_invoice" };
  }

  if (filters.search?.trim()) {
    const searchRegex = new RegExp(filters.search.trim(), "i");

    const [matchingVendors, matchingCampaigns] = await Promise.all([
      Vendor.find({
        $or: [
          { name: searchRegex },
          { contactPerson: searchRegex },
          { city: searchRegex },
        ],
      })
        .select("_id")
        .lean(),
      Campaign.find({
        $or: [
          { name: searchRegex },
          { campaignCode: searchRegex },
          { city: searchRegex },
        ],
      })
        .select("_id")
        .lean(),
    ]);

    const vendorIds = matchingVendors.map((v) => v._id);
    const campaignIds = matchingCampaigns.map((c) => c._id);

    const orConditions: any[] = [
      { poNumber: searchRegex },
      { purchaseInvoiceNumber: searchRegex },
      { vendorInvoiceNumber: searchRegex },
      { pricingId: searchRegex },
      { city: searchRegex },
      { spaceType: searchRegex },
      { approvedBy: searchRegex },
    ];

    if (vendorIds.length > 0) {
      orConditions.push({ vendorId: { $in: vendorIds } });
    }

    if (campaignIds.length > 0) {
      orConditions.push({ campaignId: { $in: campaignIds } });
    }

    query.$or = orConditions;
  }

  return PurchaseOrder.find(query)
    .populate(
      "vendorId",
      "name city state status contactPerson mobile email",
    )
    .populate(
      "campaignId",
      "name campaignCode city startDate endDate status",
    )
    .populate(
      "lineItems.siteId",
      "mediaPlanNo code name city mediaType type baseCostPerDay",
    )
    .populate("createdBy", "name email")
    .sort({
      createdAt: -1,
    })
    .lean()
    .then(withPaymentSummary);
}

/* =========================================================
   GET PURCHASE ORDER BY ID
========================================================= */

export async function getPurchaseOrderById(
  id: string,
) {
  if (!mongoose.isValidObjectId(id)) {
    throw new Error(
      "Invalid purchase order ID",
    );
  }

  const po =
    await PurchaseOrder.findOne({ _id: id, deletedAt: null })
      .populate(
        "vendorId",
        "name city state status contactPerson mobile email",
      )
      .populate(
        "campaignId",
        "name campaignCode city startDate endDate status",
      )
      .populate(
        "lineItems.siteId",
        "mediaPlanNo code name city mediaType type baseCostPerDay",
      )
      .populate("createdBy", "name email")
      .lean();

  if (!po) {
    throw new Error(
      "Purchase order not found",
    );
  }

  const [withPaid] = await withPaymentSummary([po]);
  return withPaid;
}

/* =========================================================
   PAYMENTS — recorded as Vendor Payments (PaymentOut, paise)
   linked by poId, so the PO and the Vendor Payments page agree.
   PO amounts are rupees.
========================================================= */

export type POPaymentStatus = "Pending" | "Partial" | "Paid";

/** Adds paidAmount / balanceAmount / paymentStatus (rupees) from the linked vendor payments. */
async function withPaymentSummary<T extends { _id: unknown; totalAmount?: number }>(orders: T[]) {
  if (!orders.length) return orders as Array<T & { paidAmount: number; balanceAmount: number; paymentStatus: POPaymentStatus }>;
  // A vendor payment can be spread over several purchase invoices: only its share counts here.
  const byId = await sumPaidByBill("po", orders.map((o) => o._id));
  return orders.map((o) => {
    const s = byId.get(String(o._id));
    const total = o.totalAmount || 0;
    const paid = s ? round2(s.paise / 100) : 0;
    const balance = round2(Math.max(0, total - paid));
    const paymentStatus: POPaymentStatus =
      paid <= 0 ? "Pending" : paid + 0.005 >= total ? "Paid" : "Partial";
    return { ...o, paidAmount: paid, balanceAmount: balance, paymentStatus, paymentDate: s?.last ?? null };
  });
}

export async function listPurchaseOrderPayments(id: string) {
  if (!mongoose.isValidObjectId(id)) throw new Error("Invalid purchase order ID");
  const poId = new mongoose.Types.ObjectId(id);
  const payments = await PaymentOut.find({
    deletedAt: null,
    $or: [{ "allocations.poId": poId }, { poId, partyKey: { $in: [null, ""] } }],
  })
    .sort({ paidAt: -1, createdAt: -1 })
    .populate("recordedBy", "fullName workEmail")
    .lean();
  // A payment spread over several purchase invoices shows the part applied to this one.
  const share = (p: any) =>
    p.partyKey
      ? (p.allocations || []).filter((a: any) => String(a.poId) === id).reduce((s: number, a: any) => s + (a.amount || 0), 0)
      : p.amount || 0;
  return payments.map((p: any) => ({
    _id: String(p._id),
    amount: round2(share(p) / 100),
    paymentTotal: round2((p.amount || 0) / 100),
    paidAt: p.paidAt,
    method: p.method,
    transactionId: p.transactionId || "",
    vendorInvoice: p.vendorInvoice || "",
    notes: p.notes || "",
    reconciled: Boolean(p.reconciled),
    recordedByName: p.recordedBy?.fullName || "",
    createdAt: p.createdAt,
  }));
}

/**
 * Record a vendor payment from a purchase invoice's page. The payment belongs to the
 * vendor and is spread over the vendor's purchase invoices oldest first, so it may first
 * clear an older bill; anything above every balance stays as an advance.
 */
export async function recordPurchaseOrderPayment(
  id: string,
  input: RecordPOPaymentInput,
  ctx: RequestContext,
) {
  const po = await getPurchaseOrderById(id);
  // Like a proforma: a PO is paid through its Purchase Invoice.
  if (po.documentType !== "purchase_invoice") {
    throw new ValidationError(
      "Payments can't be recorded on a purchase order. Convert it to a Purchase Invoice first.",
    );
  }
  if (po.status === "Draft") {
    throw new ValidationError("Issue the purchase invoice before recording a payment");
  }
  if (po.status === "Cancelled") {
    throw new ValidationError("A cancelled purchase order can't be paid");
  }

  const vendorId = po.vendorId && typeof po.vendorId === "object" ? (po.vendorId as any)._id : po.vendorId;
  await paymentOutService.createPartyPaymentOut(
    {
      vendorId: String(vendorId),
      amount: Math.round(input.amount * 100),
      paidAt: new Date(input.paidAt as any),
      method: input.method as any,
      category: (input.category || "media_cost") as any,
      // The vendor's bill number from the Purchase Invoice, unless another was given.
      vendorInvoice: input.vendorInvoice || po.vendorInvoiceNumber || "",
      transactionId: input.transactionId || "",
      notes: input.notes || `Payment for ${po.purchaseInvoiceNumber || po.poNumber}`,
      attachments: [],
    },
    ctx as any,
  );
  await pushHistory(id, ctx, `Payment recorded: ${rupeeText(input.amount)}${input.method ? ` (${input.method})` : ""} — applied to the vendor's purchase invoices oldest first`);

  return {
    order: await getPurchaseOrderById(id),
    payments: await listPurchaseOrderPayments(id),
  };
}

export async function deletePurchaseOrderPayment(id: string, paymentId: string, ctx: RequestContext) {
  if (!mongoose.isValidObjectId(id) || !mongoose.isValidObjectId(paymentId)) {
    throw new ValidationError("Invalid payment");
  }
  const poObjId = new mongoose.Types.ObjectId(id);
  const linked = await PaymentOut.exists({
    _id: new mongoose.Types.ObjectId(paymentId),
    deletedAt: null,
    $or: [{ poId: poObjId }, { "allocations.poId": poObjId }],
  });
  if (!linked) throw new ValidationError("This payment isn't on this purchase order");
  const payment = await PaymentOut.findById(paymentId).select("amount").lean();
  await paymentOutService.deletePaymentOut(paymentId, ctx as any);
  await pushHistory(id, ctx, `Payment removed: ${rupeeText((payment?.amount ?? 0) / 100)}`);
  return {
    order: await getPurchaseOrderById(id),
    payments: await listPurchaseOrderPayments(id),
  };
}

/* =========================================================
   OPTIONS FOR PURCHASE ORDER CREATION
========================================================= */

export async function listCampaignOptionsForPO() {
  const campaigns = await Campaign.find(
    { deletedAt: null },
    "_id name campaignCode city state status startDate endDate clientName leadId",
  )
    .populate("leadId", "companyName")
    .sort({ createdAt: -1 })
    .limit(500)
    .lean();

  return campaigns.map((c: any) => ({
    _id: String(c._id),
    name: c.name,
    campaignCode: c.campaignCode,
    city: c.city,
    state: c.state || "",
    status: c.status,
    startDate: c.startDate,
    endDate: c.endDate,
    clientName: c.leadId?.companyName || c.clientName || "",
  }));
}

export async function listVendorOptionsForPO() {
  const vendors = await Vendor.find(
    { status: "Active", deletedAt: null },
    "_id name citiesServed state status gstNumber primaryContact",
  )
    .sort({ name: 1 })
    .lean();

  return vendors.map((v: any) => ({
    _id: String(v._id),
    name: v.name,
    city: v.citiesServed?.[0] || "",
    state: v.state || "",
    address: [v.citiesServed?.[0], v.state].filter(Boolean).join(", "),
    gstin: v.gstNumber || "",
    status: v.status,
    contactPerson: v.primaryContact?.name || "",
    mobile: v.primaryContact?.phone || "",
  }));
}

/* =========================================================
   CREATE PURCHASE ORDER
========================================================= */

export async function createPurchaseOrder(
  input: CreatePurchaseOrderInput,
  ctx: RequestContext,
) {
  /* -------------------------------------------------------
     VENDOR VALIDATION
  ------------------------------------------------------- */

  if (
    !input.vendorId ||
    !mongoose.isValidObjectId(
      input.vendorId,
    )
  ) {
    throw new Error(
      `Invalid vendor ID: ${input.vendorId}`,
    );
  }

  const vendor =
    await findActiveVendorById(
      input.vendorId,
    );

  if (!vendor) {
    throw new Error(
      `Active vendor not found: ${input.vendorId}`,
    );
  }

  if (vendor.status !== "Active") {
    throw new Error(
      `Vendor "${vendor.name}" is not Active`,
    );
  }

  /* -------------------------------------------------------
     CAMPAIGN (OPTIONAL)
  ------------------------------------------------------- */

  const userId = getUserId(ctx);

  let campaignObjectId: mongoose.Types.ObjectId | null = null;
  let campaignName = "";
  if (input.campaignId && mongoose.isValidObjectId(input.campaignId)) {
    const existing = await Campaign.findById(input.campaignId, "name").lean();
    if (!existing) throw new Error("Campaign not found");
    campaignObjectId = existing._id as mongoose.Types.ObjectId;
    campaignName = existing.name;
  } else if (input.newCampaign) {
    const created = await createCampaignFromPO(input.newCampaign, userId);
    campaignObjectId = created._id as mongoose.Types.ObjectId;
    campaignName = created.name;
  }

  /* -------------------------------------------------------
     LINE ITEMS (OPTIONAL)
  ------------------------------------------------------- */

  let lineItems: IPurchaseOrderLineItem[] = [];
  if (input.lineItems && input.lineItems.length > 0) {
    lineItems = buildLineItems(input.lineItems);
  }

  /* -------------------------------------------------------
     PRICING FORMULAS & CALCULATIONS
  ------------------------------------------------------- */

  const cardRate = Number(input.cardRate) || 0;
  const negotiatedRate = Number(input.negotiatedRate) || 0;

  // Discount Given = Card Rate - Negotiated Rate
  const discountGiven =
    typeof input.discountGiven === "number"
      ? input.discountGiven
      : Math.max(0, cardRate - negotiatedRate);

  // Discount % = (Discount Given / Card Rate) * 100
  const discountPercent =
    typeof input.discountPercent === "number"
      ? input.discountPercent
      : cardRate > 0
        ? Number(((discountGiven / cardRate) * 100).toFixed(2))
        : 0;

  // Company Cost Price defaults to Negotiated Rate
  const companyCostPrice =
    typeof input.companyCostPrice === "number" && input.companyCostPrice >= 0
      ? input.companyCostPrice
      : negotiatedRate;

  const companySellingPrice = Number(input.companySellingPrice) || 0;

  // Profit Per Unit = Selling Price - Cost Price
  const profitPerUnit =
    typeof input.profitPerUnit === "number"
      ? input.profitPerUnit
      : companySellingPrice - companyCostPrice;

  // Profit Margin % = (Profit Per Unit / Cost Price) * 100
  const profitMarginPercent =
    typeof input.profitMarginPercent === "number"
      ? input.profitMarginPercent
      : companyCostPrice > 0
        ? Number(((profitPerUnit / companyCostPrice) * 100).toFixed(2))
        : 0;

  const validityFrom = input.validityFrom ? new Date(input.validityFrom) : undefined;
  const validityTo = input.validityTo ? new Date(input.validityTo) : undefined;

  let durationDays = Number(input.durationDays) || 30;
  if (
    validityFrom &&
    validityTo &&
    !Number.isNaN(validityFrom.getTime()) &&
    !Number.isNaN(validityTo.getTime())
  ) {
    const diff = Math.floor((validityTo.getTime() - validityFrom.getTime()) / 86400000) + 1;
    if (diff > 0 && !input.durationDays) {
      durationDays = diff;
    }
  }

  // Invoice-style lines: totals are worked out here (subtotal + per-line tax).
  const taxedLines = lineItems.length > 0 && input.lineItems!.some((li) => li.rate !== undefined);
  const totals = taxedLines ? purchaseOrderTotals(lineItems) : null;

  // Round Off (±) goes on top of subtotal + tax.
  const roundOff = totals ? round2(Number(input.roundOff) || 0) : 0;
  let totalAmount = totals ? round2(totals.totalAmount + roundOff) : Number(input.totalAmount) || 0;
  if (!totalAmount) {
    if (lineItems.length > 0) {
      totalAmount = calculateTotal(lineItems);
    } else {
      totalAmount = negotiatedRate;
    }
  }

  // A Purchase Invoice made directly (no PO first) uses its MO-PI number as poNumber too,
  // so the unique index holds; convertedAt stays empty ("not from a PO").
  const direct = input.documentType === "purchase_invoice";
  const poNumber = direct ? await generatePurchaseInvoiceNumber() : await generatePONumber();
  const pricingId =
    input.pricingId ||
    `PR-${poNumber.replace(/^MO-P[OI]-/i, "")}`;

  const po = await PurchaseOrder.create({
    poNumber,
    pricingId,
    ...(direct
      ? {
          documentType: "purchase_invoice",
          purchaseInvoiceNumber: poNumber,
          purchaseInvoiceDate: input.poDate ? new Date(input.poDate) : new Date(),
        }
      : {}),
    campaignId: campaignObjectId,
    campaignName,
    vendorId: new mongoose.Types.ObjectId(input.vendorId),
    vendorName: vendor.name,
    ...documentFields(input),
    ...(await companySnapshot()),
    subtotal: totals?.subtotal ?? totalAmount,
    gstAmount: totals?.gstAmount ?? 0,

    city: input.city || (vendor as any).city || vendor.citiesServed?.[0] || "",
    spaceType: input.spaceType || "Billboard",

    cardRate,
    negotiatedRate,
    discountGiven,
    discountPercent,

    companyCostPrice,
    companySellingPrice,
    profitPerUnit,
    profitMarginPercent,

    durationDays,
    validityFrom,
    validityTo,

    negotiationRounds: Number(input.negotiationRounds) || 1,
    negotiationNotes: input.negotiationNotes || "",
    approvedBy: input.approvedBy || "",

    lineItems,
    totalAmount,
    status: "Draft",

    editHistory: [
      {
        modifiedBy: userId ?? null,
        modifiedByName: ctx.user?.name ?? "",
        modifiedAt: new Date(),
        changesSummary: `${direct ? "Purchase Invoice" : "Purchase Order"} created (${rupeeText(totalAmount)})`,
        note: "",
      },
    ],

    createdBy: userId,
    updatedBy: userId,
  });

  return getPurchaseOrderById(po._id.toString());
}

/* =========================================================
   UPDATE PURCHASE ORDER
========================================================= */

export async function updatePurchaseOrder(
  id: string,
  input: UpdatePurchaseOrderInput,
  ctx: RequestContext,
) {
  if (!mongoose.isValidObjectId(id)) {
    throw new Error(
      "Invalid purchase order ID",
    );
  }

  const existing =
    await PurchaseOrder.findById(id);

  if (!existing) {
    throw new Error(
      "Purchase order not found",
    );
  }

  // Like Sales Invoices: editable after it's issued (every change goes on the audit trail),
  // but not once cancelled.
  if (existing.status === "Cancelled") {
    throw new ConflictError(`A cancelled ${docLabel(existing).toLowerCase()} can't be edited`);
  }
  const vendorBefore = String(existing.vendorId ?? "");
  const before = {
    vendor: existing.vendorName ?? "",
    campaign: existing.campaignName ?? "",
    date: existing.poDate ? existing.poDate.toISOString().slice(0, 10) : "",
    total: existing.totalAmount ?? 0,
    lines: existing.lineItems?.length ?? 0,
    roundOff: existing.roundOff ?? 0,
    status: existing.status,
    vendorBill: existing.vendorInvoiceNumber ?? "",
    terms: JSON.stringify(existing.termsAndConditions ?? []),
    bank: JSON.stringify(existing.bankDetails ?? {}),
    place: existing.placeOfSupply ?? "",
  };
  const wasDraft = existing.status === "Draft";

  /* UPDATE VENDOR */
  if (input.vendorId) {
    if (!mongoose.isValidObjectId(input.vendorId)) {
      throw new Error(`Invalid vendor ID: ${input.vendorId}`);
    }

    const vendor = await findActiveVendorById(input.vendorId);
    if (!vendor || vendor.status !== "Active") {
      throw new Error("Active vendor not found");
    }

    existing.vendorId = new mongoose.Types.ObjectId(input.vendorId);
    existing.vendorName = vendor.name;
  }

  if (input.campaignId && mongoose.isValidObjectId(input.campaignId)) {
    const campaign = await Campaign.findById(input.campaignId, "name").lean();
    if (!campaign) throw new Error("Campaign not found");
    existing.campaignId = campaign._id as mongoose.Types.ObjectId;
    existing.campaignName = campaign.name;
  } else if (input.newCampaign) {
    const created = await createCampaignFromPO(input.newCampaign, getUserId(ctx));
    existing.campaignId = created._id as mongoose.Types.ObjectId;
    existing.campaignName = created.name;
  } else if (input.campaignId !== undefined) {
    existing.campaignId = null;
    existing.campaignName = "";
  }

  existing.set(documentFields(input));
  if (existing.documentType === "purchase_invoice" && input.poDate) {
    existing.purchaseInvoiceDate = new Date(input.poDate);
  }
  // Drafts pick up the latest Company settings for "Bill From"; an issued document keeps
  // the details it was issued with.
  if (wasDraft) existing.set(await companySnapshot());

  if (input.city !== undefined) existing.city = input.city;
  if (input.spaceType !== undefined) existing.spaceType = input.spaceType;
  if (input.pricingId !== undefined) existing.pricingId = input.pricingId;

  if (input.cardRate !== undefined) existing.cardRate = Number(input.cardRate) || 0;
  if (input.negotiatedRate !== undefined) existing.negotiatedRate = Number(input.negotiatedRate) || 0;

  const cardRate = existing.cardRate || 0;
  const negotiatedRate = existing.negotiatedRate || 0;
  const discountGiven = Math.max(0, cardRate - negotiatedRate);
  existing.discountGiven = discountGiven;
  existing.discountPercent =
    cardRate > 0 ? Number(((discountGiven / cardRate) * 100).toFixed(2)) : 0;

  if (input.companyCostPrice !== undefined) {
    existing.companyCostPrice = Number(input.companyCostPrice) || 0;
  } else if (!existing.companyCostPrice) {
    existing.companyCostPrice = negotiatedRate;
  }

  if (input.companySellingPrice !== undefined) {
    existing.companySellingPrice = Number(input.companySellingPrice) || 0;
  }

  const cost = existing.companyCostPrice || 0;
  const sell = existing.companySellingPrice || 0;
  existing.profitPerUnit = sell - cost;
  existing.profitMarginPercent =
    cost > 0 ? Number((((sell - cost) / cost) * 100).toFixed(2)) : 0;

  if (input.durationDays !== undefined) existing.durationDays = Number(input.durationDays) || 30;
  if (input.validityFrom !== undefined) existing.validityFrom = input.validityFrom ? new Date(input.validityFrom) : undefined;
  if (input.validityTo !== undefined) existing.validityTo = input.validityTo ? new Date(input.validityTo) : undefined;
  if (input.negotiationRounds !== undefined) existing.negotiationRounds = Number(input.negotiationRounds) || 1;
  if (input.negotiationNotes !== undefined) existing.negotiationNotes = input.negotiationNotes;
  if (input.approvedBy !== undefined) existing.approvedBy = input.approvedBy;
  if (input.status !== undefined) existing.status = input.status;

  if (input.lineItems) {
    existing.lineItems = buildLineItems(input.lineItems);
    if (input.lineItems.some((li) => li.rate !== undefined)) {
      const totals = purchaseOrderTotals(existing.lineItems);
      existing.subtotal = totals.subtotal;
      existing.gstAmount = totals.gstAmount;
      existing.totalAmount = round2(totals.totalAmount + (existing.roundOff || 0));
    } else {
      existing.totalAmount = calculateTotal(existing.lineItems);
      existing.subtotal = existing.totalAmount;
      existing.gstAmount = 0;
    }
  } else if (input.roundOff !== undefined && existing.lineItems.some((li) => li.rate !== undefined)) {
    // Only the Round Off changed.
    existing.totalAmount = round2((existing.subtotal || 0) + (existing.gstAmount || 0) + (existing.roundOff || 0));
  } else if (input.totalAmount !== undefined) {
    existing.totalAmount = Number(input.totalAmount) || 0;
  } else if (!existing.totalAmount) {
    existing.totalAmount = negotiatedRate;
  }

  // Lowering the total below what's been paid is allowed: the vendor's payments are
  // spread again oldest first and the extra moves to other bills or the advance.

  const changes: string[] = [];
  if (before.vendor !== (existing.vendorName ?? "")) changes.push(`Vendor: ${before.vendor || "—"} → ${existing.vendorName}`);
  if (before.campaign !== (existing.campaignName ?? "")) changes.push(`Campaign: ${before.campaign || "—"} → ${existing.campaignName || "—"}`);
  const newDate = existing.poDate ? existing.poDate.toISOString().slice(0, 10) : "";
  if (before.date !== newDate) changes.push(`Date: ${before.date || "—"} → ${newDate || "—"}`);
  if (Math.abs(before.total - (existing.totalAmount ?? 0)) > 0.004) {
    changes.push(`Total: ${rupeeText(before.total)} → ${rupeeText(existing.totalAmount)}`);
  }
  if (before.lines !== (existing.lineItems?.length ?? 0)) changes.push(`Line items: ${before.lines} → ${existing.lineItems?.length ?? 0}`);
  else if (input.lineItems) changes.push("Line items updated");
  if (Math.abs(before.roundOff - (existing.roundOff ?? 0)) > 0.004) changes.push(`Round off: ${rupeeText(before.roundOff)} → ${rupeeText(existing.roundOff)}`);
  if (before.status !== existing.status) changes.push(`Status: ${before.status} → ${existing.status}`);
  if (before.vendorBill !== (existing.vendorInvoiceNumber ?? "")) changes.push(`Vendor bill no.: ${before.vendorBill || "—"} → ${existing.vendorInvoiceNumber || "—"}`);
  if (before.place !== (existing.placeOfSupply ?? "")) changes.push("Place of supply updated");
  if (before.terms !== JSON.stringify(existing.termsAndConditions ?? [])) changes.push("Terms & conditions updated");
  if (before.bank !== JSON.stringify(existing.bankDetails ?? {})) changes.push("Bank details updated");
  logHistory(existing, ctx, changes.length ? changes.join("; ") : `${docLabel(existing)} saved (no field changes)`, wasDraft ? "" : "Edited after issue");

  existing.updatedBy = getUserId(ctx);

  await existing.save();

  // Total, vendor or status may have changed: spread the vendor's payments again.
  await reallocateVendor(existing.vendorId);
  if (vendorBefore && vendorBefore !== String(existing.vendorId)) await reallocateVendor(vendorBefore);

  return getPurchaseOrderById(id);
}

/* =========================================================
   DUPLICATE — a new Draft copy (new number, today's date),
   like "Duplicate" on Sales Invoices.
========================================================= */

export async function duplicatePurchaseOrder(id: string, ctx: RequestContext) {
  if (!mongoose.isValidObjectId(id)) throw new NotFoundError("Purchase order not found");
  const source = await PurchaseOrder.findOne({ _id: id, deletedAt: null }).lean();
  if (!source) throw new NotFoundError("Purchase order not found");

  const vendor = await findActiveVendorById(String(source.vendorId));
  if (!vendor || vendor.status !== "Active") {
    throw new ValidationError(`Vendor "${source.vendorName ?? ""}" is no longer active — pick another vendor before reusing this ${docLabel(source).toLowerCase()}`);
  }

  const isPI = source.documentType === "purchase_invoice";
  const userId = getUserId(ctx);
  const sourceNumber = isPI ? source.purchaseInvoiceNumber || source.poNumber : source.poNumber;

  // Drop identity, numbering, lifecycle and audit fields; keep the commercial content.
  const {
    _id: _omitId,
    poNumber: _omitPo,
    purchaseInvoiceNumber: _omitPi,
    purchaseInvoiceDate: _omitPiDate,
    vendorInvoiceNumber: _omitBill,
    convertedAt: _omitConv,
    convertedBy: _omitConvBy,
    issuedAt: _omitIssued,
    pdfKey: _omitPdf,
    editHistory: _omitHistory,
    createdAt: _omitCreated,
    updatedAt: _omitUpdated,
    deletedAt: _omitDeleted,
    ...content
  } = source as typeof source & { createdAt?: Date; updatedAt?: Date; deletedAt?: Date | null };
  void [_omitId, _omitPo, _omitPi, _omitPiDate, _omitBill, _omitConv, _omitConvBy, _omitIssued, _omitPdf, _omitHistory, _omitCreated, _omitUpdated, _omitDeleted];

  for (let attempt = 0; ; attempt += 1) {
    const number = isPI ? await generatePurchaseInvoiceNumber() : await generatePONumber();
    try {
      const copy = await PurchaseOrder.create({
        ...content,
        ...(await companySnapshot()),
        poNumber: number,
        pricingId: `PR-${number.replace(/^MO-P[OI]-/i, "")}`,
        ...(isPI ? { documentType: "purchase_invoice", purchaseInvoiceNumber: number, purchaseInvoiceDate: new Date() } : {}),
        vendorName: vendor.name,
        poDate: new Date(),
        status: "Draft",
        editHistory: [
          {
            modifiedBy: userId ?? null,
            modifiedByName: ctx.user?.name ?? "",
            modifiedAt: new Date(),
            changesSummary: `Duplicated from ${sourceNumber}`,
            note: "",
          },
        ],
        createdBy: userId,
        updatedBy: userId,
      });
      return getPurchaseOrderById(String(copy._id));
    } catch (err: any) {
      if (err?.code !== 11000 || attempt >= 4) throw err;
    }
  }
}

/* =========================================================
   ISSUE PURCHASE ORDER
========================================================= */

export async function issuePurchaseOrder(
  id: string,
  ctx: RequestContext,
) {
  if (!mongoose.isValidObjectId(id)) {
    throw new Error(
      "Invalid purchase order ID",
    );
  }

  const po =
    await PurchaseOrder.findById(id);

  if (!po) {
    throw new Error(
      "Purchase order not found",
    );
  }

  if (po.status !== "Draft") {
    throw new Error(
      `Cannot issue a purchase order with status "${po.status}"`,
    );
  }

  po.status = "Issued";
  po.issuedAt = new Date();
  po.updatedBy = getUserId(ctx);
  logHistory(po, ctx, `${docLabel(po)} issued`);

  await po.save();
  // An issued purchase invoice is a bill: an advance to the vendor fills it.
  await reallocateVendor(po.vendorId);

  return getPurchaseOrderById(id);
}

/* =========================================================
   CANCEL PURCHASE ORDER
========================================================= */

export async function cancelPurchaseOrder(
  id: string,
  ctx: RequestContext,
) {
  if (!mongoose.isValidObjectId(id)) {
    throw new Error(
      "Invalid purchase order ID",
    );
  }

  const po =
    await PurchaseOrder.findById(id);

  if (!po) {
    throw new Error(
      "Purchase order not found",
    );
  }

  if (po.status === "Cancelled") {
    throw new Error(
      "Purchase order is already cancelled",
    );
  }

  logHistory(po, ctx, `Status: ${po.status} → Cancelled`, `${docLabel(po)} cancelled`);
  po.status = "Cancelled";
  po.updatedBy = getUserId(ctx);

  await po.save();
  // Its payments move to the vendor's other bills (or the advance).
  await reallocateVendor(po.vendorId);

  return getPurchaseOrderById(id);
}
/* =========================================================
   DELETE (soft) — a PO or Purchase Invoice with vendor payments
   can't be deleted until those payments are removed.
========================================================= */

export async function deletePurchaseOrder(id: string, ctx: RequestContext) {
  if (!mongoose.isValidObjectId(id)) throw new NotFoundError("Purchase order not found");
  const po = await PurchaseOrder.findOne({ _id: id, deletedAt: null });
  if (!po) throw new NotFoundError("Purchase order not found");

  const payments = (await listPurchaseOrderPayments(String(po._id))).filter((p) => p.amount > 0).length;
  if (payments > 0) {
    throw new ConflictError(
      `This ${po.documentType === "purchase_invoice" ? "purchase invoice" : "purchase order"} has ${payments} vendor payment${payments === 1 ? "" : "s"}. Remove them first, then delete it.`,
    );
  }

  po.deletedAt = new Date();
  po.updatedBy = getUserId(ctx);
  await po.save();
  await reallocateVendor(po.vendorId);
  return { _id: String(po._id) };
}

/* =========================================================
   CONVERT TO PURCHASE INVOICE
   In place, like Proforma → Sales Invoice: the record, its lines and
   its vendor payments stay; it leaves the PO list for Purchase Invoices.
========================================================= */

async function generatePurchaseInvoiceNumber(): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `MO-PI-${year}-`;
  const last = await PurchaseOrder.findOne(
    { purchaseInvoiceNumber: { $regex: `^${prefix}` } },
    "purchaseInvoiceNumber",
  )
    .sort({ purchaseInvoiceNumber: -1 })
    .lean();
  const lastSeq = Number(last?.purchaseInvoiceNumber?.slice(prefix.length)) || 0;
  return `${prefix}${String(lastSeq + 1).padStart(4, "0")}`;
}

export async function convertToPurchaseInvoice(
  id: string,
  input: ConvertToPurchaseInvoiceInput,
  ctx: RequestContext,
) {
  if (!mongoose.isValidObjectId(id)) {
    throw new ValidationError("Invalid purchase order ID");
  }

  const po = await PurchaseOrder.findById(id);
  if (!po) {
    throw new ValidationError("Purchase order not found");
  }
  if (po.documentType === "purchase_invoice") {
    throw new ValidationError(`${po.poNumber} is already Purchase Invoice ${po.purchaseInvoiceNumber}`);
  }
  if (po.status === "Draft") {
    throw new ValidationError("Issue the purchase order before converting it to a Purchase Invoice");
  }
  if (po.status === "Cancelled") {
    throw new ValidationError("A cancelled purchase order can't be converted");
  }

  // Two people converting at once could pick the same number: retry on the unique index.
  for (let attempt = 0; ; attempt += 1) {
    po.documentType = "purchase_invoice";
    po.purchaseInvoiceNumber = await generatePurchaseInvoiceNumber();
    po.purchaseInvoiceDate = input.invoiceDate ? new Date(input.invoiceDate) : new Date();
    po.vendorInvoiceNumber = input.vendorInvoiceNumber || "";
    po.convertedAt = new Date();
    po.convertedBy = getUserId(ctx);
    po.updatedBy = getUserId(ctx);
    if (attempt === 0) {
      logHistory(
        po,
        ctx,
        `Converted from Purchase Order ${po.poNumber} to Purchase Invoice ${po.purchaseInvoiceNumber}${po.vendorInvoiceNumber ? ` (vendor bill ${po.vendorInvoiceNumber})` : ""}`,
      );
    } else {
      po.editHistory![po.editHistory!.length - 1].changesSummary =
        `Converted from Purchase Order ${po.poNumber} to Purchase Invoice ${po.purchaseInvoiceNumber}${po.vendorInvoiceNumber ? ` (vendor bill ${po.vendorInvoiceNumber})` : ""}`;
    }
    try {
      await po.save();
      break;
    } catch (err: any) {
      if (err?.code !== 11000 || attempt >= 4) throw err;
    }
  }

  // Now a bill: an advance to the vendor fills it.
  await reallocateVendor(po.vendorId);
  return getPurchaseOrderById(id);
}