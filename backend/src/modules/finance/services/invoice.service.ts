import crypto from 'crypto';
import { Types } from 'mongoose';
import { Invoice, type IInvoice, type IInvoiceItem, type InvoiceType, type InvoiceStatus, type InvoiceTaxType } from '../models/invoice.model.js';
import { PaymentIn } from '../models/paymentIn.model.js';
import { paymentInService } from './paymentIn.service.js';
import { invoicePartyKey, reallocateClient, reallocateForInvoice } from './allocation.service.js';
import Campaign from '../../campaigns/campaign.model.js';
import { Lead } from '../../leads/leads.model.js';
import { Client } from '../models/client.model.js';
import { Employee } from '../../employees/employees.model.js';
import { NotFoundError, ValidationError, ForbiddenError } from '../../../core/errors/index.js';
import { toObjectId } from '../../../core/db/basePlugin.js';
import type { RequestContext } from '../../../core/context.js';
import { renderPdf, formatPaise, lineItemsTable, horizontalRule, imageBuffer, drawBankBlock, type TableColumn } from '../../../core/pdf/index.js';
import { getDocumentSignature } from '../../settings/document-signature.js';
import { getCompanyBrand, getDocumentBank, type CompanyBank } from '../../settings/company-profile.js';
import { COMPANY } from '../../../config/company.js';
import type {
  CreateInvoiceInput,
  UpdateInvoiceInput,
  ListInvoicesQuery,
  RecordInvoicePaymentInput,
} from '../validators/invoice.validator.js';

export interface InvoiceDto {
  id: string;
  _id: string;
  type: InvoiceType;
  invoicePrefix: string;
  invoiceNumber: string;
  shareToken?: string;
  partyId?: string | null;
  partyName: string;
  billingAddress: string;
  shippingAddress: string;
  gstin: string;
  placeOfSupply: string;
  contactPerson: string;
  contactMobile: string;
  contactEmail: string;
  campaignId?: string | null;
  campaignCode?: string;
  campaignName?: string;
  invoiceDate: string;
  dueDate: string;
  items: Array<{
    name: string;
    description: string;
    hsn: string;
    quantity: number;
    unit: string;
    discount?: number; // in paise
    rate: number; // in paise
    taxPercent: number;
    /** GST = CGST + SGST (half each); IGST = one inter-state tax. */
    taxType: InvoiceTaxType;
    taxAmount: number; // in paise
    amount: number; // in paise
  }>;
  subtotal: number;
  discount: number;
  additionalCharges: number;
  taxableAmount: number;
  taxAmount: number;
  tcs: number;
  roundOff: number;
  totalAmount: number;
  amountReceived: number;
  balanceAmount: number;
  status: InvoiceStatus;
  bankDetails?: {
    bankName?: string;
    accountNumber?: string;
    ifsc?: string;
    branch?: string;
    accountHolderName?: string;
  };
  termsAndConditions?: string;
  notes?: string;
  /** Public share view only: the admin-set company bank + UPI QR printed on the invoice. */
  documentBank?: CompanyBank | null;
  editHistory: Array<{
    modifiedBy: { id: string; name: string } | null;
    modifiedAt: string;
    changesSummary: string;
    note?: string;
  }>;
  createdBy: {
    id: string;
    name: string;
    email?: string;
  } | null;
  payments?: Array<{
    id: string;
    /** Part of the payment applied to this invoice (paise). */
    amount: number;
    /** The whole payment, when it was spread over several invoices. */
    paymentTotal?: number;
    receivedAt: string;
    method: string;
    transactionId?: string;
    notes?: string;
    reconciled: boolean;
  }>;
  createdAt: string;
  updatedAt: string;
}

export interface PaginatedInvoices {
  invoices: InvoiceDto[];
  total: number;
  count: number;
  totalAmount: number;
  totalReceived: number;
  totalBalance: number;
  /** Every live invoice of this type, whatever the filters (for the tab badge). */
  typeTotal: number;
  /** Invoices the summary cards add up (search / party / dates, any status). */
  cardCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface RecentPricePoint {
  invoiceNumber: string;
  invoiceDate: string;
  itemName: string;
  rate: number; // in paise
  quantity: number;
  unit: string;
  taxPercent: number;
}

/**
 * Tax lines for an invoice summary, grouped by rate:
 * a GST line is split half CGST + half SGST (5% → "CGST @ 2.5%" + "SGST @ 2.5%"),
 * an IGST line stays whole ("IGST @ 18%"). Amounts in paise; CGST + SGST always
 * add back up to the line's tax (any odd paisa goes to SGST).
 */
export function taxBreakdown(
  items: Array<{ taxPercent?: number; taxType?: string; taxAmount?: number }>
): Array<{ label: string; amount: number }> {
  const sums = new Map<string, { order: number; amount: number }>();
  const add = (label: string, order: number, amount: number) => {
    const cur = sums.get(label);
    if (cur) cur.amount += amount;
    else sums.set(label, { order, amount });
  };
  const pct = (n: number) => `${Number(n.toFixed(2))}%`;

  for (const item of items) {
    const rate = Number(item.taxPercent) || 0;
    const tax = Math.round(Number(item.taxAmount) || 0);
    if (rate <= 0 || tax <= 0) continue;
    if (item.taxType === 'IGST') {
      add(`IGST @ ${pct(rate)}`, 2000 + rate, tax);
    } else {
      const cgst = Math.floor(tax / 2);
      add(`CGST @ ${pct(rate / 2)}`, rate * 2, cgst);
      add(`SGST @ ${pct(rate / 2)}`, rate * 2 + 1, tax - cgst);
    }
  }
  return [...sums.entries()]
    .sort((a, b) => a[1].order - b[1].order)
    .map(([label, v]) => ({ label, amount: v.amount }));
}

function iso(date?: Date | null): string {
  return date ? date.toISOString() : new Date().toISOString();
}

function calculateTotals(
  items: Array<{
    name: string;
    description?: string;
    hsn?: string;
    quantity?: number;
    unit?: string;
    discount?: number;
    rate: number;
    taxPercent?: number;
    taxType?: InvoiceTaxType;
  }>,
  discount: number = 0,
  additionalCharges: number = 0,
  tcs: number = 0,
  roundOff: number = 0,
  amountReceived: number = 0
) {
  let subtotal = 0;
  let totalItemDiscount = 0;
  let totalTax = 0;

  const processedItems: IInvoiceItem[] = items.map((item) => {
    const qty = Math.max(0.001, item.quantity || 1);
    // Kept to 1/10000 paisa (not whole paise) so a full price split over a quantity
    // (e.g. ₹10,000 ÷ 18 sites) multiplies back to exactly that price.
    const rate = Math.max(0, Math.round((item.rate || 0) * 10000) / 10000);
    const lineDiscount = Math.max(0, Math.round(item.discount || 0));
    const baseAmount = Math.round(qty * rate);
    const taxableLineAmount = Math.max(0, baseAmount - lineDiscount);
    const taxPercent = Math.max(0, Math.min(100, item.taxPercent !== undefined ? item.taxPercent : 18));
    const taxAmount = Math.round((taxableLineAmount * taxPercent) / 100);
    const lineTotal = taxableLineAmount + taxAmount;

    subtotal += baseAmount;
    totalItemDiscount += lineDiscount;
    totalTax += taxAmount;

    return {
      name: item.name.trim(),
      description: item.description?.trim() || '',
      // HSN/SAC is optional: blank stays blank (the PDF prints "-").
      hsn: item.hsn?.trim() || '',
      quantity: qty,
      unit: item.unit?.trim() || 'Nos',
      discount: lineDiscount,
      rate,
      taxPercent,
      taxType: item.taxType === 'IGST' ? 'IGST' : 'GST',
      taxAmount,
      amount: lineTotal,
    };
  });

  const cleanDiscount = Math.max(0, Math.round(discount || 0));
  const cleanCharges = Math.max(0, Math.round(additionalCharges || 0));
  const taxableAmount = Math.max(0, subtotal - totalItemDiscount - cleanDiscount + cleanCharges);
  const cleanTcs = Math.max(0, Math.round(tcs || 0));
  const cleanRoundOff = Math.round(roundOff || 0);

  const totalAmount = Math.max(0, taxableAmount + totalTax + cleanTcs + cleanRoundOff);
  const cleanReceived = Math.max(0, Math.min(totalAmount, Math.round(amountReceived || 0)));
  const balanceAmount = Math.max(0, totalAmount - cleanReceived);

  return {
    items: processedItems,
    subtotal,
    discount: cleanDiscount,
    additionalCharges: cleanCharges,
    taxableAmount,
    taxAmount: totalTax,
    tcs: cleanTcs,
    roundOff: cleanRoundOff,
    totalAmount,
    amountReceived: cleanReceived,
    balanceAmount,
  };
}

async function generateNextInvoiceNumber(type: InvoiceType, requestedPrefix?: string): Promise<string> {
  const isPI = type === 'proforma';
  let basePrefix: string;

  if (requestedPrefix && requestedPrefix.trim()) {
    const raw = requestedPrefix.trim();
    if (raw.includes('-')) {
      basePrefix = raw;
    } else {
      basePrefix = `${raw}-TEST`;
    }
  } else {
    basePrefix = isPI ? 'PI-TEST' : 'INV-TEST';
  }

  // Escape special regex characters in basePrefix
  const escapedPrefix = basePrefix.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
  const pattern = new RegExp(`^${escapedPrefix}-(\\d+)$`, 'i');

  // Query ALL invoices matching this prefix (including soft-deleted)
  const existingInvoices = await Invoice.find({ invoiceNumber: pattern })
    .select('invoiceNumber')
    .lean();

  let maxSeq = 0;
  for (const inv of existingInvoices) {
    if (inv.invoiceNumber) {
      const match = inv.invoiceNumber.match(pattern);
      if (match && match[1]) {
        const seq = parseInt(match[1], 10);
        if (!isNaN(seq) && seq > maxSeq) {
          maxSeq = seq;
        }
      }
    }
  }

  let nextSeq = maxSeq + 1;
  let candidate = `${basePrefix}-${String(nextSeq).padStart(3, '0')}`;

  // Extra guard: loop to ensure candidate does not collide with any existing record
  while (await Invoice.exists({ invoiceNumber: candidate })) {
    nextSeq++;
    candidate = `${basePrefix}-${String(nextSeq).padStart(3, '0')}`;
  }

  return candidate;
}

/**
 * Payments that pay this invoice, newest first. A party payment can pay several
 * invoices: `amount` here is only the part applied to this one.
 */
async function invoicePayments(invoiceId: unknown): Promise<any[]> {
  const id = String(invoiceId);
  const docs = await PaymentIn.find({
    deletedAt: null,
    $or: [
      { 'allocations.invoiceId': toObjectId(id) },
      { invoiceId: toObjectId(id), partyKey: { $in: [null, ''] } },
    ],
  })
    .sort({ receivedAt: -1 })
    .lean();
  return docs.map((p: any) => {
    if (!p.partyKey) return p;
    const share = (p.allocations || [])
      .filter((a: any) => String(a.invoiceId) === id)
      .reduce((s: number, a: any) => s + (a.amount || 0), 0);
    return { ...p, totalAmount: p.amount, amount: share };
  });
}

function toInvoiceDto(doc: any, linkedPayments: any[] = []): InvoiceDto {
  const creator = doc.createdBy as any;
  const campaign = doc.campaignId as any;

  return {
    id: String(doc._id),
    _id: String(doc._id),
    type: doc.type,
    invoicePrefix: doc.invoicePrefix || (doc.type === 'proforma' ? 'PI' : 'INV'),
    invoiceNumber: doc.invoiceNumber,
    shareToken: doc.shareToken || String(doc._id),
    partyId: doc.partyId ? String(doc.partyId) : null,
    partyName: doc.partyName,
    billingAddress: doc.billingAddress || '',
    shippingAddress: doc.shippingAddress || '',
    gstin: doc.gstin || '',
    placeOfSupply: doc.placeOfSupply || COMPANY.defaultPlaceOfSupply,
    contactPerson: doc.contactPerson || '',
    contactMobile: doc.contactMobile || '',
    contactEmail: doc.contactEmail || '',
    campaignId: doc.campaignId ? String(campaign?._id || doc.campaignId) : null,
    campaignCode: campaign?.campaignCode || '',
    campaignName: campaign?.name || '',
    invoiceDate: iso(doc.invoiceDate),
    dueDate: iso(doc.dueDate),
    items: (doc.items || []).map((i: any) => ({
      name: i.name,
      description: i.description || '',
      hsn: i.hsn || '',
      quantity: i.quantity,
      unit: i.unit || 'Nos',
      discount: i.discount || 0,
      rate: i.rate,
      taxPercent: i.taxPercent,
      taxType: i.taxType === 'IGST' ? 'IGST' : 'GST',
      taxAmount: i.taxAmount,
      amount: i.amount,
    })),
    subtotal: doc.subtotal || 0,
    discount: doc.discount || 0,
    additionalCharges: doc.additionalCharges || 0,
    taxableAmount: doc.taxableAmount || 0,
    taxAmount: doc.taxAmount || 0,
    tcs: doc.tcs || 0,
    roundOff: doc.roundOff || 0,
    totalAmount: doc.totalAmount || 0,
    amountReceived: doc.amountReceived || 0,
    balanceAmount: doc.balanceAmount || 0,
    status: doc.status || 'Draft',
    bankDetails: doc.bankDetails || {},
    termsAndConditions: doc.termsAndConditions || '',
    notes: doc.notes || '',
    editHistory: (doc.editHistory || []).map((h: any) => ({
      modifiedBy: h.modifiedBy
        ? { id: String(h.modifiedBy._id || h.modifiedBy), name: h.modifiedBy.fullName || h.modifiedBy.name || 'User' }
        : null,
      modifiedAt: iso(h.modifiedAt),
      changesSummary: h.changesSummary || '',
      note: h.note || '',
    })),
    createdBy: creator
      ? {
          id: String(creator._id || doc.createdBy),
          name: creator.fullName || creator.name || 'Staff',
          email: creator.workEmail || creator.email || '',
        }
      : null,
    payments: linkedPayments.map((p) => ({
      id: String(p._id),
      amount: p.amount,
      paymentTotal: p.totalAmount ?? p.amount,
      receivedAt: iso(p.receivedAt),
      method: p.method,
      transactionId: p.transactionId || '',
      notes: p.notes || '',
      reconciled: Boolean(p.reconciled),
    })),
    createdAt: iso(doc.createdAt),
    updatedAt: iso(doc.updatedAt),
  };
}

export const invoiceService = {
  /** Create a new Sales or Proforma Invoice */
  async createInvoice(input: CreateInvoiceInput, ctx: RequestContext): Promise<InvoiceDto> {
    const creatorId = toObjectId(ctx.user.id);
    let partyId = input.partyId ? toObjectId(input.partyId) : null;
    let campaignId = input.campaignId ? toObjectId(input.campaignId) : null;

    // Verify party if provided: a CRM lead or a Finance-created party (Client)
    if (partyId) {
      const known = (await Lead.exists({ _id: partyId })) || (await Client.exists({ _id: partyId, deletedAt: null }));
      if (!known) {
        partyId = null;
      }
    }

    // Verify campaign if provided
    if (campaignId) {
      const camp = await Campaign.findById(campaignId).lean();
      if (!camp) {
        campaignId = null;
      }
    }

    const type = input.type || 'sales_invoice';
    const prefix = input.invoicePrefix || (type === 'proforma' ? 'PI' : 'INV');
    let invoiceNumber = input.invoiceNumber?.trim();

    if (!invoiceNumber) {
      invoiceNumber = await generateNextInvoiceNumber(type, prefix);
    } else {
      // Check for duplicate number across all invoices (unique index applies to soft-deleted too)
      const existing = await Invoice.findOne({ invoiceNumber });
      if (existing) {
        throw new ValidationError(`Invoice number ${invoiceNumber} already exists`);
      }
    }

    const totals = calculateTotals(
      input.items,
      input.discount,
      input.additionalCharges,
      input.tcs,
      input.roundOff,
      0
    );

    const shareToken = crypto.randomBytes(16).toString('hex');

    const doc = new Invoice({
      type,
      invoicePrefix: prefix,
      invoiceNumber,
      shareToken,
      partyId,
      partyName: input.partyName.trim(),
      billingAddress: input.billingAddress || '',
      shippingAddress: input.shippingAddress || '',
      gstin: input.gstin || '',
      placeOfSupply: input.placeOfSupply || COMPANY.defaultPlaceOfSupply,
      contactPerson: input.contactPerson || '',
      contactMobile: input.contactMobile || '',
      contactEmail: input.contactEmail || '',
      campaignId,
      invoiceDate: new Date(input.invoiceDate),
      dueDate: new Date(input.dueDate),
      items: totals.items,
      subtotal: totals.subtotal,
      discount: totals.discount,
      additionalCharges: totals.additionalCharges,
      taxableAmount: totals.taxableAmount,
      taxAmount: totals.taxAmount,
      tcs: totals.tcs,
      roundOff: totals.roundOff,
      totalAmount: totals.totalAmount,
      amountReceived: 0,
      balanceAmount: totals.totalAmount,
      status: input.status || 'Draft',
      bankDetails: input.bankDetails || {},
      termsAndConditions: input.termsAndConditions,
      notes: input.notes,
      editHistory: [
        {
          modifiedBy: creatorId,
          modifiedAt: new Date(),
          changesSummary: `Invoice created as ${input.status || 'Draft'}`,
          note: 'Initial creation',
        },
      ],
      createdBy: creatorId,
      isDeleted: false,
    });

    await doc.save();

    // A party advance fills a new sales invoice straight away.
    await reallocateForInvoice(doc, ctx.user.id);
    const fresh = await Invoice.findById(doc._id).populate(['createdBy', 'campaignId']);
    return toInvoiceDto(fresh ?? doc, await invoicePayments(doc._id));
  },

  /** List invoices with filtering & pagination */
  async listInvoices(query: ListInvoicesQuery, _ctx: RequestContext): Promise<PaginatedInvoices> {
    const filter: Record<string, any> = { isDeleted: false };

    if (query.type) {
      filter.type = query.type;
    }

    if (query.status === 'outstanding') {
      // Issued invoices that still have money due (drafts and cancelled ones are not receivable).
      filter.status = { $nin: ['Draft', 'Cancelled'] };
      filter.balanceAmount = { $gt: 0 };
    } else if (query.status && query.status !== 'all') {
      filter.status = query.status;
    }

    if (query.partyId) {
      filter.partyId = toObjectId(query.partyId);
    }

    if (query.campaignId) {
      filter.campaignId = toObjectId(query.campaignId);
    }

    if (query.search) {
      const term = query.search.trim();
      filter.$or = [
        { invoiceNumber: { $regex: term, $options: 'i' } },
        { partyName: { $regex: term, $options: 'i' } },
        { gstin: { $regex: term, $options: 'i' } },
      ];
    }

    if (query.startDate || query.endDate) {
      filter.invoiceDate = {};
      if (query.startDate) filter.invoiceDate.$gte = new Date(query.startDate);
      if (query.endDate) filter.invoiceDate.$lte = new Date(query.endDate);
    }

    // The summary cards follow search / party / dates, but not the status filter: picking a
    // status narrows the list, it must not change the totals above it.
    const cardFilter: Record<string, any> = { ...filter };
    delete cardFilter.status;
    delete cardFilter.balanceAmount;

    const page = Math.max(1, query.page || 1);
    const pageSize = Math.min(100, Math.max(1, query.pageSize || 20));
    const skip = (page - 1) * pageSize;
    const [docs, total, aggregates, typeTotal, cardCount] = await Promise.all([
      Invoice.find(filter)
        .populate('createdBy', 'fullName name email workEmail')
        .populate('campaignId', 'campaignCode name')
        .sort({ invoiceDate: -1, createdAt: -1 })
        .skip(skip)
        .limit(pageSize)
        .lean(),
      Invoice.countDocuments(filter),
      Invoice.aggregate([
        { $match: cardFilter },
        {
          $group: {
            _id: null,
            totalAmount: { $sum: '$totalAmount' },
            totalReceived: { $sum: '$amountReceived' },
            // Money still due: drafts and cancelled invoices are not receivable.
            totalBalance: {
              $sum: { $cond: [{ $in: ['$status', ['Draft', 'Cancelled']] }, 0, '$balanceAmount'] },
            },
          },
        },
      ]),
      Invoice.countDocuments({ isDeleted: false, ...(query.type ? { type: query.type } : {}) }),
      Invoice.countDocuments(cardFilter),
    ]);

    const totals = aggregates[0] || { totalAmount: 0, totalReceived: 0, totalBalance: 0 };

    return {
      invoices: docs.map((d) => toInvoiceDto(d)),
      total,
      count: docs.length,
      totalAmount: totals.totalAmount,
      totalReceived: totals.totalReceived,
      totalBalance: totals.totalBalance,
      typeTotal,
      cardCount,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize) || 1,
    };
  },

  /** Get single invoice by ID with linked payment records */
  async getInvoiceById(id: string, _ctx: RequestContext): Promise<InvoiceDto> {
    const objId = toObjectId(id);
    const doc = await Invoice.findOne({ _id: objId, isDeleted: false })
      .populate('createdBy', 'fullName name email workEmail')
      .populate('editHistory.modifiedBy', 'fullName name')
      .populate('campaignId', 'campaignCode name');

    if (!doc) {
      throw new NotFoundError('Invoice not found');
    }

    // Find linked payments
    const payments = await invoicePayments(doc._id);

    return toInvoiceDto(doc, payments);
  },

  /** Update an existing invoice */
  async updateInvoice(id: string, input: UpdateInvoiceInput, ctx: RequestContext): Promise<InvoiceDto> {
    const objId = toObjectId(id);
    const doc = await Invoice.findOne({ _id: objId, isDeleted: false });

    if (!doc) {
      throw new NotFoundError('Invoice not found');
    }

    const modifierId = toObjectId(ctx.user.id);
    const changes: string[] = [];
    const keyBefore = invoicePartyKey(doc);

    if (input.partyName && input.partyName !== doc.partyName) {
      changes.push(`Party: ${doc.partyName} → ${input.partyName}`);
      doc.partyName = input.partyName.trim();
    }
    if (input.partyId !== undefined) {
      doc.partyId = input.partyId ? toObjectId(input.partyId) : null;
    }
    if (input.billingAddress !== undefined) doc.billingAddress = input.billingAddress;
    if (input.shippingAddress !== undefined) doc.shippingAddress = input.shippingAddress;
    if (input.gstin !== undefined) doc.gstin = input.gstin;
    if (input.placeOfSupply !== undefined) doc.placeOfSupply = input.placeOfSupply;
    if (input.contactPerson !== undefined) doc.contactPerson = input.contactPerson;
    if (input.contactMobile !== undefined) doc.contactMobile = input.contactMobile;
    if (input.contactEmail !== undefined) doc.contactEmail = input.contactEmail;
    if (input.invoiceDate) doc.invoiceDate = new Date(input.invoiceDate);
    if (input.dueDate) doc.dueDate = new Date(input.dueDate);
    if (input.bankDetails) doc.bankDetails = input.bankDetails as any;
    if (input.termsAndConditions !== undefined) doc.termsAndConditions = input.termsAndConditions;
    if (input.notes !== undefined) doc.notes = input.notes;
    if (input.status && input.status !== doc.status) {
      changes.push(`Status: ${doc.status} → ${input.status}`);
      doc.status = input.status;
    }

    // If items or financial fields are updated, recalculate
    const items = input.items || doc.items;
    const discount = input.discount !== undefined ? input.discount : doc.discount;
    const additionalCharges = input.additionalCharges !== undefined ? input.additionalCharges : doc.additionalCharges;
    const tcs = input.tcs !== undefined ? input.tcs : doc.tcs;
    const roundOff = input.roundOff !== undefined ? input.roundOff : doc.roundOff;

    const totals = calculateTotals(
      items,
      discount,
      additionalCharges,
      tcs,
      roundOff,
      doc.amountReceived
    );

    if (input.items) changes.push(`Updated ${items.length} line items`);
    if (totals.totalAmount !== doc.totalAmount) {
      changes.push(`Total: ${formatPaise(doc.totalAmount)} → ${formatPaise(totals.totalAmount)}`);
    }

    doc.items = totals.items;
    doc.subtotal = totals.subtotal;
    doc.discount = totals.discount;
    doc.additionalCharges = totals.additionalCharges;
    doc.taxableAmount = totals.taxableAmount;
    doc.taxAmount = totals.taxAmount;
    doc.tcs = totals.tcs;
    doc.roundOff = totals.roundOff;
    doc.totalAmount = totals.totalAmount;
    doc.balanceAmount = totals.balanceAmount;

    if (changes.length > 0) {
      doc.editHistory.push({
        modifiedBy: modifierId,
        modifiedAt: new Date(),
        changesSummary: changes.join('; '),
        note: input.editNote || 'Invoice updated',
      });
    }

    await doc.save();

    // Total, party or status may have changed: spread the party's payments again
    // (and the old party's, if the invoice moved to another client).
    if (doc.type === 'sales_invoice') {
      const keyAfter = invoicePartyKey(doc);
      await reallocateClient(keyAfter, ctx.user.id);
      if (keyBefore !== keyAfter) await reallocateClient(keyBefore, ctx.user.id);
    }
    const fresh = await Invoice.findById(doc._id).populate(['createdBy', 'editHistory.modifiedBy', 'campaignId']);

    const payments = await invoicePayments(doc._id);
    return toInvoiceDto(fresh ?? doc, payments);
  },

  /** Soft delete an invoice */
  async deleteInvoice(id: string, ctx: RequestContext): Promise<{ success: boolean; message: string }> {
    const objId = toObjectId(id);
    const doc = await Invoice.findOne({ _id: objId, isDeleted: false });

    if (!doc) {
      throw new NotFoundError('Invoice not found');
    }

    // Check if invoice has payments recorded
    const paymentCount = (await invoicePayments(doc._id)).filter((p) => (p.amount || 0) > 0).length;
    if (paymentCount > 0) {
      throw new ValidationError('Cannot delete an invoice that has recorded client payments. Cancel the invoice or remove linked payments first.');
    }

    doc.isDeleted = true;
    doc.editHistory.push({
      modifiedBy: toObjectId(ctx.user.id),
      modifiedAt: new Date(),
      changesSummary: 'Invoice deleted (soft delete)',
      note: 'Deleted by user',
    });

    await doc.save();
    await reallocateForInvoice(doc, ctx.user.id);
    return { success: true, message: `Invoice ${doc.invoiceNumber} deleted successfully` };
  },

  /** Duplicate an existing invoice / proforma */
  async duplicateInvoice(id: string, ctx: RequestContext): Promise<InvoiceDto> {
    const original = await this.getInvoiceById(id, ctx);
    const nextNumber = await generateNextInvoiceNumber(original.type, original.invoicePrefix);
    const shareToken = crypto.randomBytes(16).toString('hex');

    const doc = new Invoice({
      type: original.type,
      invoicePrefix: original.invoicePrefix,
      invoiceNumber: nextNumber,
      shareToken,
      partyId: original.partyId ? toObjectId(original.partyId) : null,
      partyName: original.partyName,
      billingAddress: original.billingAddress,
      shippingAddress: original.shippingAddress,
      gstin: original.gstin,
      placeOfSupply: original.placeOfSupply,
      contactPerson: original.contactPerson,
      contactMobile: original.contactMobile,
      contactEmail: original.contactEmail,
      campaignId: original.campaignId ? toObjectId(original.campaignId) : null,
      invoiceDate: new Date(),
      dueDate: new Date(Date.now() + 15 * 24 * 60 * 60 * 1000), // 15 days default
      items: original.items,
      subtotal: original.subtotal,
      discount: original.discount,
      additionalCharges: original.additionalCharges,
      taxableAmount: original.taxableAmount,
      taxAmount: original.taxAmount,
      tcs: original.tcs,
      roundOff: original.roundOff,
      totalAmount: original.totalAmount,
      amountReceived: 0,
      balanceAmount: original.totalAmount,
      status: 'Draft',
      bankDetails: original.bankDetails,
      termsAndConditions: original.termsAndConditions,
      notes: original.notes,
      editHistory: [
        {
          modifiedBy: toObjectId(ctx.user.id),
          modifiedAt: new Date(),
          changesSummary: `Duplicated from ${original.invoiceNumber}`,
          note: 'Duplication',
        },
      ],
      createdBy: toObjectId(ctx.user.id),
      isDeleted: false,
    });

    await doc.save();
    await reallocateForInvoice(doc, ctx.user.id);
    const fresh = await Invoice.findById(doc._id).populate(['createdBy', 'campaignId']);
    return toInvoiceDto(fresh ?? doc, await invoicePayments(doc._id));
  },

  /**
   * Record a client payment from an invoice's page. The payment belongs to the invoice's
   * party and is spread over that party's sales invoices oldest first — so it may first
   * clear an older invoice, and anything above every balance stays as an advance.
   */
  async recordInvoicePayment(
    invoiceId: string,
    input: RecordInvoicePaymentInput,
    ctx: RequestContext
  ): Promise<{ invoice: InvoiceDto; payment: any }> {
    const objId = toObjectId(invoiceId);
    const invoice = await Invoice.findOne({ _id: objId, isDeleted: false });

    if (!invoice) {
      throw new NotFoundError('Invoice not found');
    }

    // A proforma is a reference estimate — payments go on the tax invoice it becomes.
    if (invoice.type === 'proforma') {
      throw new ValidationError(
        'Payments cannot be recorded on a proforma invoice. Convert it to a tax invoice first.'
      );
    }
    if (invoice.status === 'Cancelled') {
      throw new ValidationError('A cancelled invoice cannot take a payment');
    }

    const payment = await paymentInService.createPartyPaymentIn(
      {
        partyKey: invoicePartyKey(invoice),
        amount: input.amount,
        receivedAt: new Date(input.receivedAt),
        method: input.method,
        transactionId: input.transactionId || '',
        notes: input.notes || '',
        attachments: input.attachments || [],
      },
      ctx,
    );

    const fresh = await Invoice.findById(invoice._id).populate(['createdBy', 'campaignId']);
    return {
      invoice: toInvoiceDto(fresh ?? invoice, await invoicePayments(invoice._id)),
      payment,
    };
  },

  /** Get recent historical sales prices for a given party and item */
  async getRecentPartyPrices(partyId: string, itemName?: string): Promise<RecentPricePoint[]> {
    const partyObjId = toObjectId(partyId);
    const filter: Record<string, any> = {
      partyId: partyObjId,
      isDeleted: false,
      status: { $in: ['Sent', 'Partially Paid', 'Paid', 'Draft'] },
    };

    const invoices = await Invoice.find(filter)
      .sort({ invoiceDate: -1, createdAt: -1 })
      .limit(10)
      .lean();

    const pricePoints: RecentPricePoint[] = [];

    for (const inv of invoices) {
      for (const item of inv.items || []) {
        if (!itemName || item.name.toLowerCase().includes(itemName.toLowerCase())) {
          pricePoints.push({
            invoiceNumber: inv.invoiceNumber,
            invoiceDate: iso(inv.invoiceDate),
            itemName: item.name,
            rate: item.rate,
            quantity: item.quantity,
            unit: item.unit,
            taxPercent: item.taxPercent,
          });
        }
      }
    }

    return pricePoints.slice(0, 10);
  },

  /** Generate PDF buffer for invoice */
  async generateInvoicePdf(id: string): Promise<Buffer> {
    const doc = await Invoice.findOne({ _id: toObjectId(id), isDeleted: false })
      .populate('campaignId', 'campaignCode name')
      .lean();

    if (!doc) {
      throw new NotFoundError('Invoice not found');
    }

    const title = doc.type === 'proforma' ? 'PROFORMA INVOICE' : 'TAX INVOICE';
    
    // Check if any line item has discount
    const hasItemDiscount = (doc.items || []).some((item) => (item.discount || 0) > 0);
    const totalItemDiscount = (doc.items || []).reduce((acc, item) => acc + (item.discount || 0), 0);

    const rows = (doc.items || []).map((item, idx) => {
      const descText = item.description?.trim() ? `${item.name}\n${item.description.trim()}` : item.name;
      const hsnText = item.hsn?.trim() || '-';
      // The form no longer asks for a unit; older invoices may still carry one.
      const qtyText = item.unit && item.unit !== 'Nos' ? `${item.quantity} ${item.unit}` : String(item.quantity);
      const rateText = formatPaise(item.rate);
      const taxText = `${item.taxPercent}% ${item.taxType === 'IGST' ? 'IGST' : 'GST'} (${formatPaise(item.taxAmount)})`;
      const amountText = formatPaise(item.amount);

      if (hasItemDiscount) {
        const discText = (item.discount && item.discount > 0) ? formatPaise(item.discount) : '-';
        return [
          String(idx + 1),
          descText,
          hsnText,
          qtyText,
          discText,
          rateText,
          taxText,
          amountText,
        ];
      }

      return [
        String(idx + 1),
        descText,
        hsnText,
        qtyText,
        rateText,
        taxText,
        amountText,
      ];
    });

    const columns: TableColumn[] = hasItemDiscount
      ? [
          { header: '#', width: 0.05 },
          { header: 'Item & Description', width: 0.29 },
          { header: 'HSN/SAC', width: 0.10 },
          { header: 'Qty', width: 0.10 },
          { header: 'Discount', width: 0.11, align: 'right' },
          { header: 'Rate', width: 0.11, align: 'right' },
          { header: 'Tax', width: 0.10, align: 'right' },
          { header: 'Amount', width: 0.14, align: 'right' },
        ]
      : [
          { header: '#', width: 0.05 },
          { header: 'Item & Description', width: 0.35 },
          { header: 'HSN/SAC', width: 0.12 },
          { header: 'Qty', width: 0.12 },
          { header: 'Rate', width: 0.11, align: 'right' },
          { header: 'Tax', width: 0.11, align: 'right' },
          { header: 'Amount', width: 0.14, align: 'right' },
        ];

    const totals: Array<[string, number]> = [
      ['Subtotal', doc.subtotal],
    ];

    if (totalItemDiscount > 0) totals.push(['Item Discount (-)', -totalItemDiscount]);
    if (doc.discount > 0) totals.push(['Discount (-)', -doc.discount]);
    if (doc.additionalCharges > 0) totals.push(['Additional Charges (+)', doc.additionalCharges]);
    totals.push(['Taxable Amount', doc.taxableAmount]);
    // GST split into CGST + SGST (half each), IGST as one — grouped by rate.
    for (const row of taxBreakdown(doc.items || [])) totals.push([row.label, row.amount]);
    totals.push(['Total Tax', doc.taxAmount]);
    if (doc.tcs > 0) totals.push(['TCS (+)', doc.tcs]);
    if (doc.roundOff !== 0) totals.push(['Round Off', doc.roundOff]);
    totals.push(['Grand Total', doc.totalAmount]);
    if (doc.amountReceived > 0) totals.push(['Amount Received', doc.amountReceived]);
    if (doc.balanceAmount > 0) totals.push(['Balance Due', doc.balanceAmount]);

    // Build meta fields - ONLY non-empty/filled records!
    const meta: Array<[string, string]> = [
      ['Invoice Date', new Date(doc.invoiceDate).toLocaleDateString('en-IN')],
      ['Due Date', new Date(doc.dueDate).toLocaleDateString('en-IN')],
      ['Bill To', doc.partyName],
    ];
    if (doc.billingAddress?.trim()) meta.push(['Address', doc.billingAddress.trim()]);
    if (doc.gstin?.trim()) meta.push(['GSTIN', doc.gstin.trim()]);
    if (doc.placeOfSupply?.trim()) meta.push(['Place of Supply', doc.placeOfSupply.trim()]);
    if (doc.contactPerson?.trim()) meta.push(['Contact Person', doc.contactPerson.trim()]);
    if (doc.contactMobile?.trim()) meta.push(['Mobile', doc.contactMobile.trim()]);
    if (doc.contactEmail?.trim()) meta.push(['Email', doc.contactEmail.trim()]);
    const campaign = doc.campaignId as any;
    if (campaign?.name || campaign?.campaignCode) {
      meta.push(['Campaign', [campaign.campaignCode, campaign.name].filter(Boolean).join(' - ')]);
    }
    meta.push(['Status', doc.status]);

    const [companySignature, brand, companyBank] = await Promise.all([
      getDocumentSignature(),
      getCompanyBrand(),
      getDocumentBank(),
    ]);
    // Admin-set company bank (Settings → Company settings) first; else the invoice's own.
    const ownBank = doc.bankDetails;
    const bank = companyBank ?? {
      bankName: ownBank?.bankName?.trim() || '',
      accountHolder: ownBank?.accountHolderName?.trim() || '',
      accountNumber: ownBank?.accountNumber?.trim() || '',
      ifsc: ownBank?.ifsc?.trim() || '',
      branch: ownBank?.branch?.trim() || '',
      upiId: '',
      upiQrImage: null,
    };
    return renderPdf({
      brand,
      title,
      reference: doc.invoiceNumber,
      meta,
      build: (pdfDoc) => {
        lineItemsTable(pdfDoc, {
          columns,
          rows,
          totals,
        });

        // Bank details + UPI QR — only what is filled in
        drawBankBlock(pdfDoc, bank);

        // Terms block - ONLY print if filled!
        if (doc.termsAndConditions?.trim()) {
          pdfDoc.moveDown(1);
          horizontalRule(pdfDoc);
          pdfDoc.moveDown(0.5);
          pdfDoc.fontSize(8).font('Helvetica-Bold').fillColor('#0f172a').text('Terms & Conditions:');
          pdfDoc.fontSize(7).font('Helvetica').fillColor('#64748b').text(doc.termsAndConditions.trim());
        }

        // Notes block - ONLY print if filled!
        if (doc.notes?.trim()) {
          pdfDoc.moveDown(0.8);
          pdfDoc.fontSize(8).font('Helvetica-Bold').fillColor('#0f172a').text('Notes:');
          pdfDoc.fontSize(7).font('Helvetica').fillColor('#64748b').text(doc.notes.trim());
        }

        // Signatory & Notes block
        pdfDoc.moveDown(2);
        if (pdfDoc.y > pdfDoc.page.height - 110) pdfDoc.addPage();
        const sigY = pdfDoc.y;

        pdfDoc
          .fontSize(8)
          .font('Helvetica')
          .fillColor('#64748b')
          .text('Thank you for your business!\nThis is a computer-generated document.', 48, sigY, { width: 260 });

        pdfDoc
          .fontSize(9)
          .font('Helvetica-Bold')
          .fillColor('#0f172a')
          .text('For MEDIA OCTUS PVT LTD', pdfDoc.page.width - 248, sigY, { width: 200, align: 'right' });

        // Company signature & stamp (Settings → Document signature), right-aligned
        const right = pdfDoc.page.width - 48;
        const imgTop = sigY + 14;
        const stampBuf = imageBuffer(companySignature.stampImage);
        const signBuf = imageBuffer(companySignature.signatureImage);
        try {
          if (stampBuf) pdfDoc.image(stampBuf, right - 200, imgTop - 2, { fit: [44, 44] });
          if (signBuf) pdfDoc.image(signBuf, right - 120, imgTop, { fit: [120, 34], align: 'right' });
        } catch {
          // a broken image must not stop the invoice from rendering
        }

        const lineY = imgTop + 40;
        pdfDoc.moveTo(right - 150, lineY).lineTo(right, lineY).lineWidth(0.5).strokeColor('#cbd5e1').stroke();
        if (companySignature.signatoryName) {
          pdfDoc
            .fontSize(8.5)
            .font('Helvetica-Bold')
            .fillColor('#0f172a')
            .text(companySignature.signatoryName, right - 200, lineY + 4, { width: 200, align: 'right' });
        }
        pdfDoc
          .fontSize(8)
          .font('Helvetica')
          .fillColor('#64748b')
          .text(companySignature.signatoryDesignation || 'Authorized Signatory', right - 200, pdfDoc.y + (companySignature.signatoryName ? 1 : lineY + 4 - pdfDoc.y), {
            width: 200,
            align: 'right',
          });
      },
    });
  },

  /** Convert an existing Proforma Invoice into a Sales Invoice */
  async convertToSalesInvoice(id: string, ctx: RequestContext): Promise<InvoiceDto> {
    const objId = toObjectId(id);
    const doc = await Invoice.findOne({ _id: objId, isDeleted: false });

    if (!doc) {
      throw new NotFoundError('Proforma invoice not found');
    }

    if (doc.type === 'sales_invoice') {
      throw new ValidationError('Invoice is already a Sales Tax Invoice');
    }

    const previousNumber = doc.invoiceNumber;
    const newInvoiceNumber = await generateNextInvoiceNumber('sales_invoice', 'INV');

    doc.type = 'sales_invoice';
    doc.invoicePrefix = 'INV';
    doc.invoiceNumber = newInvoiceNumber;
    doc.status = 'Sent';
    doc.editHistory.push({
      modifiedBy: toObjectId(ctx.user.id),
      modifiedAt: new Date(),
      changesSummary: `Converted Proforma ${previousNumber} to Sales Tax Invoice ${newInvoiceNumber}`,
      note: 'Converted from Proforma',
    });

    await doc.save();
    // Now a bill: the party's advance (if any) fills it.
    await reallocateForInvoice(doc, ctx.user.id);
    const fresh = await Invoice.findById(doc._id).populate(['createdBy', 'campaignId']);

    const payments = await invoicePayments(doc._id);
    return toInvoiceDto(fresh ?? doc, payments);
  },

  /** Public unauthenticated invoice lookup by secure shareToken */
  async getPublicInvoiceByToken(token: string): Promise<InvoiceDto> {
    if (!token || typeof token !== 'string') {
      throw new ValidationError('Invalid or missing invoice token');
    }

    const cleanToken = token.trim();
    let query: Record<string, any> = { shareToken: cleanToken, isDeleted: false };

    if (Types.ObjectId.isValid(cleanToken)) {
      query = { $or: [{ shareToken: cleanToken }, { _id: toObjectId(cleanToken) }], isDeleted: false };
    }

    const doc = await Invoice.findOne(query)
      .populate('campaignId', 'campaignCode name')
      .lean();

    if (!doc) {
      throw new NotFoundError('Invoice not found or link has expired');
    }

    const payments = await invoicePayments(doc._id);
    // Admin-set company bank + UPI QR, shown in place of the invoice's own bank when set.
    return { ...toInvoiceDto(doc, payments), documentBank: await getDocumentBank() };
  },

  /** Public unauthenticated PDF download by secure shareToken */
  async generatePublicInvoicePdfByToken(token: string): Promise<Buffer> {
    if (!token || typeof token !== 'string') {
      throw new ValidationError('Invalid or missing invoice token');
    }

    const cleanToken = token.trim();
    let query: Record<string, any> = { shareToken: cleanToken, isDeleted: false };

    if (Types.ObjectId.isValid(cleanToken)) {
      query = { $or: [{ shareToken: cleanToken }, { _id: toObjectId(cleanToken) }], isDeleted: false };
    }

    const doc = await Invoice.findOne(query).lean();
    if (!doc) {
      throw new NotFoundError('Invoice not found or link has expired');
    }

    return this.generateInvoicePdf(String(doc._id));
  },
};
