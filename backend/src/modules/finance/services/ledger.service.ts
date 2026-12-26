import { Types } from 'mongoose';
import { Invoice } from '../models/invoice.model.js';
import { PaymentIn } from '../models/paymentIn.model.js';
import { PaymentOut } from '../models/paymentOut.model.js';
import { PurchaseOrder } from '../../purchase-orders/purchase-order.model.js';
import { Vendor } from '../../vendors/vendor.model.js';
import { Lead } from '../../leads/leads.model.js';
import { NotFoundError } from '../../../core/errors/index.js';
import { Client } from '../models/client.model.js';
import { getCompanyProfile } from '../../settings/company-profile.js';

/**
 * Reports → Ledger: one account per party, Tally-style (Date, Particulars, Vch Type,
 * Vch No., Debit, Credit).
 *
 * Parties = clients we raised sales / proforma invoices for + vendors we raised
 * purchase orders / invoices for (or paid). From our side of the books:
 *   Sales Invoice     → Debit  (the client owes us)
 *   Receipt           → Credit (the client paid us)
 *   TDS               → Credit (tax the client held back and paid to the government for us)
 *   Purchase Invoice  → Credit (we owe the vendor)
 *   Payment           → Debit  (we paid the vendor)
 * Proforma Invoices and Purchase Orders are listed for reference but are not bills:
 * they don't count in the totals or the balance (`counted: false`).
 * Balance = Debit − Credit: positive "Dr" = they owe us, negative "Cr" = we owe them.
 * Amounts are rupees with 2 decimals. Cancelled documents are left out.
 */

export type VchType = 'Sales Invoice' | 'Proforma Invoice' | 'Purchase Order' | 'Purchase Invoice' | 'Receipt' | 'TDS' | 'Payment';
export type PartyKind = 'client' | 'vendor';

export interface LedgerEntry {
  id: string;
  /** YYYY-MM-DD (India time). */
  date: string;
  particulars: string;
  vchType: VchType;
  vchNo: string;
  debit: number;
  credit: number;
  /** False for Proforma Invoices and Purchase Orders — shown, not in the balance. */
  counted: boolean;
  /** Page of the document, for a link. */
  href?: string;
}

export interface LedgerParty {
  key: string;
  kind: PartyKind;
  name: string;
  gstin: string;
  /** Counted entries only. */
  debit: number;
  credit: number;
  /** Debit − Credit. */
  balance: number;
  /** All entries in the period, counted or not. */
  vouchers: number;
  lastDate: string;
}

export interface LedgerRange {
  /** YYYY-MM-DD, inclusive; both empty = all time. */
  from?: string;
  to?: string;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const rupees = (paise: number) => Math.round(paise) / 100;

function istDay(d?: Date | string | null): string {
  if (!d) return '';
  const t = new Date(d).getTime();
  if (isNaN(t)) return '';
  return new Date(t + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

const METHOD_LABELS: Record<string, string> = {
  bank_transfer: 'Bank Transfer',
  cheque: 'Cheque',
  cash: 'Cash',
  upi: 'UPI',
  card: 'Card',
  neft: 'NEFT',
  rtgs: 'RTGS',
  imps: 'IMPS',
};
const methodLabel = (m?: string) => METHOD_LABELS[m ?? ''] ?? (m ? m.replace(/_/g, ' ') : 'Bank');

const inr = (rupeeAmount: number) =>
  `₹${rupeeAmount.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

/**
 * "· Agst INV-1, INV-2 · On account ₹x" for a party payment spread over bills
 * (amounts in paise). Empty for older single-bill payments.
 */
function allocationNote(
  pay: Record<string, any>,
  billField: 'invoiceId' | 'poId',
  numbers: Map<string, string>,
): string {
  if (!pay.partyKey) return '';
  const allocs: Array<Record<string, any>> = pay.allocations || [];
  const nos = allocs.map((a) => numbers.get(String(a[billField])) || '').filter(Boolean);
  const used = allocs.reduce((s, a) => s + (Number(a.amount) || 0), 0);
  const advance = (Number(pay.amount) || 0) - used;
  return `${nos.length ? ` · Agst ${nos.join(', ')}` : ''}${advance > 0 ? ` · On account ${inr(rupees(advance))}` : ''}`;
}

/** A client's ledger key: its saved party / lead id, else its name. */
export function clientKey(partyId: unknown, name: string): string {
  return partyId ? `c:${String(partyId)}` : `c:name:${name.trim().toLowerCase()}`;
}
export const vendorKey = (vendorId: unknown) => `v:${String(vendorId)}`;

interface PartyAcc {
  key: string;
  kind: PartyKind;
  name: string;
  gstin: string;
  entries: LedgerEntry[];
}

/** Everything the ledger is built from, as stored (invoices / payments in paise, POs in rupees). */
export interface LedgerSource {
  invoices: Array<Record<string, any>>;
  paymentsIn: Array<Record<string, any>>;
  purchases: Array<Record<string, any>>;
  paymentsOut: Array<Record<string, any>>;
  /** Vendor id → name / GSTIN (for vendors only known from a payment). */
  vendors: Map<string, { name: string; gstin: string }>;
  /** Lead id → company name (for receipts not linked to an invoice). */
  leads: Map<string, string>;
}

// ---------- pure builder (tested without a database) ----------

export function buildLedger(src: LedgerSource): Map<string, PartyAcc> {
  const parties = new Map<string, PartyAcc>();
  const party = (key: string, kind: PartyKind, name: string, gstin = '') => {
    let p = parties.get(key);
    if (!p) {
      p = { key, kind, name, gstin, entries: [] };
      parties.set(key, p);
    }
    if (!p.name && name) p.name = name;
    if (!p.gstin && gstin) p.gstin = gstin;
    return p;
  };

  // Clients: sales + proforma invoices.
  const invoiceParty = new Map<string, string>();
  for (const inv of src.invoices) {
    const name = String(inv.partyName || '').trim() || 'Unnamed party';
    const key = clientKey(inv.partyId, name);
    invoiceParty.set(String(inv._id), key);
    const sales = inv.type === 'sales_invoice';
    const amount = rupees(Number(inv.totalAmount) || 0);
    party(key, 'client', name, String(inv.gstin || '').toUpperCase()).entries.push({
      id: String(inv._id),
      date: istDay(inv.invoiceDate),
      particulars: sales ? 'Sales Account' : 'Proforma (not a bill)',
      vchType: sales ? 'Sales Invoice' : 'Proforma Invoice',
      vchNo: String(inv.invoiceNumber || ''),
      debit: amount,
      credit: 0,
      counted: sales,
      href: sales ? `/finance/invoices/${inv._id}` : `/finance/proforma-invoices/${inv._id}`,
    });
  }

  const invoiceNumbers = new Map(src.invoices.map((inv) => [String(inv._id), String(inv.invoiceNumber || '')]));

  // Receipts: money in, credited to the client — the party it was recorded for (one line
  // for the whole payment, even when it pays several invoices), else the invoice's client.
  for (const pay of src.paymentsIn) {
    const viaInvoice = pay.invoiceId ? invoiceParty.get(String(pay.invoiceId)) : undefined;
    const key = pay.partyKey || viaInvoice || (pay.clientId ? clientKey(pay.clientId, '') : null);
    if (!key) continue; // not tied to any party
    const p = party(key, 'client', pay.partyName || (pay.clientId ? src.leads.get(String(pay.clientId)) ?? '' : ''));
    p.entries.push({
      id: String(pay._id),
      date: istDay(pay.receivedAt),
      particulars: `${methodLabel(pay.method)}${pay.transactionId ? ` · Ref ${pay.transactionId}` : ''}${allocationNote(pay, 'invoiceId', invoiceNumbers)}`,
      vchType: 'Receipt',
      vchNo: pay.transactionId ? String(pay.transactionId) : `RCPT-${String(pay._id).slice(-6).toUpperCase()}`,
      debit: 0,
      credit: rupees(Number(pay.amount) || 0),
      counted: true,
    });
    // TDS the client deducted: also credited (it settles the bills), as its own line.
    if (Number(pay.tdsAmount) > 0) {
      p.entries.push({
        id: `${pay._id}-tds`,
        date: istDay(pay.receivedAt),
        particulars: `TDS deducted by party${pay.tdsRate ? ` @ ${pay.tdsRate}%` : ''} (TDS Receivable)`,
        vchType: 'TDS',
        vchNo: `TDS-${String(pay._id).slice(-6).toUpperCase()}`,
        debit: 0,
        credit: rupees(Number(pay.tdsAmount) || 0),
        counted: true,
      });
    }
  }

  // Vendors: purchase orders + purchase invoices (rupees).
  for (const po of src.purchases) {
    const key = vendorKey(po.vendorId);
    const v = src.vendors.get(String(po.vendorId));
    const isPI = po.documentType === 'purchase_invoice';
    party(key, 'vendor', String(po.vendorName || v?.name || 'Unnamed vendor'), String(po.vendorGstin || v?.gstin || '').toUpperCase()).entries.push({
      id: String(po._id),
      date: istDay(isPI ? po.purchaseInvoiceDate || po.poDate || po.convertedAt : po.poDate || po.createdAt),
      particulars: isPI
        ? `Purchase Account${po.vendorInvoiceNumber ? ` · Vendor bill ${po.vendorInvoiceNumber}` : ''}`
        : 'Purchase Order (not a bill)',
      vchType: isPI ? 'Purchase Invoice' : 'Purchase Order',
      vchNo: String((isPI ? po.purchaseInvoiceNumber : '') || po.poNumber || ''),
      debit: 0,
      credit: round2(Number(po.totalAmount) || 0),
      counted: isPI,
      href: `/purchase-orders/${po._id}`,
    });
  }

  const purchaseNumbers = new Map(
    src.purchases.map((po) => [String(po._id), String(po.purchaseInvoiceNumber || po.poNumber || '')]),
  );

  // Payments: money out to vendors (paise), debited.
  for (const pay of src.paymentsOut) {
    if (!pay.vendorId) continue;
    const v = src.vendors.get(String(pay.vendorId));
    party(vendorKey(pay.vendorId), 'vendor', v?.name ?? '', v?.gstin ?? '').entries.push({
      id: String(pay._id),
      date: istDay(pay.paidAt),
      particulars: `${methodLabel(pay.method)}${pay.vendorInvoice ? ` · Vendor bill ${pay.vendorInvoice}` : ''}${allocationNote(pay, 'poId', purchaseNumbers)}`,
      vchType: 'Payment',
      vchNo: pay.transactionId ? String(pay.transactionId) : `PMT-${String(pay._id).slice(-6).toUpperCase()}`,
      debit: rupees(Number(pay.amount) || 0),
      credit: 0,
      counted: true,
    });
    // TDS we cut: also clears what we owe the vendor, shown as its own line.
    if (Number(pay.tdsAmount) > 0) {
      party(vendorKey(pay.vendorId), 'vendor', v?.name ?? '', v?.gstin ?? '').entries.push({
        id: `${String(pay._id)}-tds`,
        date: istDay(pay.paidAt),
        particulars: `TDS deducted by us${pay.tdsSection ? ` u/s ${pay.tdsSection}` : ''}${pay.tdsRate ? ` @ ${pay.tdsRate}%` : ''} (TDS Payable)`,
        vchType: 'TDS',
        vchNo: `TDS-${String(pay._id).slice(-6).toUpperCase()}`,
        debit: rupees(Number(pay.tdsAmount) || 0),
        credit: 0,
        counted: true,
      });
    }
  }

  for (const p of parties.values()) {
    if (!p.name) p.name = p.kind === 'vendor' ? 'Unnamed vendor' : 'Unnamed party';
    p.entries.sort((a, b) => a.date.localeCompare(b.date) || a.vchNo.localeCompare(b.vchNo, undefined, { numeric: true }));
  }
  return parties;
}

const inRange = (date: string, r: LedgerRange) => (!r.from || date >= r.from) && (!r.to || date <= r.to);

/** Debit, credit and balance of counted entries. */
function sums(entries: LedgerEntry[]) {
  let debit = 0;
  let credit = 0;
  for (const e of entries) {
    if (!e.counted) continue;
    debit += e.debit;
    credit += e.credit;
  }
  return { debit: round2(debit), credit: round2(credit), balance: round2(debit - credit) };
}

export function partySummary(p: PartyAcc, r: LedgerRange): LedgerParty {
  const entries = p.entries.filter((e) => inRange(e.date, r));
  const opening = r.from ? sums(p.entries.filter((e) => e.date < r.from!)).balance : 0;
  const s = sums(entries);
  return {
    key: p.key,
    kind: p.kind,
    name: p.name,
    gstin: p.gstin,
    debit: s.debit,
    credit: s.credit,
    balance: round2(opening + s.balance),
    vouchers: entries.length,
    lastDate: entries[entries.length - 1]?.date ?? '',
  };
}

export function partyStatement(p: PartyAcc, r: LedgerRange) {
  const entries = p.entries.filter((e) => inRange(e.date, r));
  const opening = r.from ? sums(p.entries.filter((e) => e.date < r.from!)).balance : 0;
  const s = sums(entries);
  return {
    party: partySummary(p, r),
    range: r,
    /** Balance carried in from before `from` (0 for all time). */
    opening,
    entries,
    /** Counted entries in the period. */
    totals: { debit: s.debit, credit: s.credit },
    closing: round2(opening + s.balance),
  };
}

// ---------- database ----------

async function loadSource(): Promise<LedgerSource> {
  const [invoices, purchases, paymentsOut] = await Promise.all([
    Invoice.find({ isDeleted: false, status: { $ne: 'Cancelled' } })
      .select('type invoiceNumber invoiceDate partyId partyName gstin totalAmount')
      .lean(),
    PurchaseOrder.find({ deletedAt: null, status: { $ne: 'Cancelled' } })
      .select('documentType poNumber purchaseInvoiceNumber purchaseInvoiceDate vendorInvoiceNumber poDate convertedAt createdAt vendorId vendorName vendorGstin totalAmount')
      .lean(),
    PaymentOut.find({ deletedAt: null }).select('vendorId amount tdsAmount tdsRate tdsSection paidAt method transactionId vendorInvoice partyKey allocations').lean(),
  ]);
  const paymentsIn = await PaymentIn.find({ deletedAt: null })
    .select('invoiceId clientId amount tdsAmount tdsRate receivedAt method transactionId partyKey partyName allocations')
    .lean();

  const vendorIds = [...new Set([...purchases.map((p) => String(p.vendorId)), ...paymentsOut.map((p) => String(p.vendorId))])]
    .filter((id) => Types.ObjectId.isValid(id));
  const leadIds = [...new Set(paymentsIn.filter((p) => !p.invoiceId && p.clientId).map((p) => String(p.clientId)))];
  const [vendorDocs, leadDocs] = await Promise.all([
    Vendor.find({ _id: { $in: vendorIds } }).select('name gstNumber').lean(),
    leadIds.length ? Lead.find({ _id: { $in: leadIds } }).select('companyName').lean() : Promise.resolve([]),
  ]);

  return {
    invoices,
    paymentsIn,
    purchases,
    paymentsOut,
    vendors: new Map(vendorDocs.map((v) => [String(v._id), { name: v.name, gstin: v.gstNumber || '' }])),
    leads: new Map(leadDocs.map((l) => [String(l._id), l.companyName])),
  };
}

export const ledgerService = {
  /** Every party with its debit / credit / balance for the period, biggest balance first. */
  async parties(range: LedgerRange) {
    const all = buildLedger(await loadSource());
    const parties = [...all.values()]
      .map((p) => partySummary(p, range))
      // In a period, keep parties with activity or a balance carried in.
      .filter((p) => p.vouchers > 0 || p.balance !== 0)
      .sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance) || a.name.localeCompare(b.name));
    const totals = parties.reduce(
      (t, p) => ({ debit: t.debit + p.debit, credit: t.credit + p.credit }),
      { debit: 0, credit: 0 },
    );
    return { range, parties, totals: { debit: round2(totals.debit), credit: round2(totals.credit) } };
  },

  /** One party's statement: opening balance, every voucher, closing balance. */
  async statement(key: string, range: LedgerRange) {
    const p = buildLedger(await loadSource()).get(key);
    if (!p) throw new NotFoundError('Party not found in the ledger');
    const [company, details] = await Promise.all([companyHeader(), partyDetails(p)]);
    // company + details are printed at the top of the PDF / Excel, as on a Tally ledger.
    return { ...partyStatement(p, range), company, details };
  },
};

export interface LedgerCompany {
  name: string;
  addressLines: string[];
  phone: string;
  email: string;
  gstin: string;
}

export interface LedgerPartyDetails {
  address: string;
  phone: string;
  email: string;
}

/** Our company, from Company settings (falls back to the built-in details). */
async function companyHeader(): Promise<LedgerCompany> {
  const profile = await getCompanyProfile();
  return {
    name: profile.details.legalName || profile.name,
    addressLines: profile.defaultOffice.addressLines,
    phone: profile.details.phone,
    email: profile.details.email,
    gstin: profile.details.gstin,
  };
}

const isId = (id: string) => Types.ObjectId.isValid(id) && String(new Types.ObjectId(id)) === id;

/**
 * The party's address / phone / email for the statement header:
 * client → its saved party, else its CRM lead, else its latest invoice;
 * vendor → its vendor record (contact) and latest purchase order (address).
 */
async function partyDetails(p: PartyAcc): Promise<LedgerPartyDetails> {
  const out: LedgerPartyDetails = { address: '', phone: '', email: '' };
  const fill = (address?: string | null, phone?: string | null, email?: string | null) => {
    if (!out.address && address?.trim()) out.address = address.trim();
    if (!out.phone && phone?.trim()) out.phone = phone.trim();
    if (!out.email && email?.trim()) out.email = email.trim();
  };

  if (p.kind === 'vendor') {
    const id = p.key.slice(2);
    if (isId(id)) {
      const [vendor, po] = await Promise.all([
        Vendor.findById(id).select('primaryContact state').lean(),
        PurchaseOrder.findOne({ vendorId: id, deletedAt: null, vendorAddress: { $nin: [null, ''] } })
          .sort({ createdAt: -1 })
          .select('vendorAddress')
          .lean(),
      ]);
      fill(po?.vendorAddress || vendor?.state, vendor?.primaryContact?.phone, vendor?.primaryContact?.email);
    }
    return out;
  }

  const id = p.key.startsWith('c:name:') ? '' : p.key.slice(2);
  if (id && isId(id)) {
    const party = await Client.findById(id).select('permanentAddress billingAddress billingSameAsPermanent primaryContact').lean();
    if (party) {
      fill(
        party.billingSameAsPermanent === false && party.billingAddress ? party.billingAddress : party.permanentAddress,
        party.primaryContact?.phone,
        party.primaryContact?.email,
      );
    } else {
      const lead = await Lead.findById(id).select('companyAddress mobile email').lean();
      fill(lead?.companyAddress, lead?.mobile, lead?.email);
    }
  }
  // Anything still missing: from the party's latest invoice.
  const invoiceIds = p.entries.filter((e) => e.vchType === 'Sales Invoice' || e.vchType === 'Proforma Invoice').map((e) => e.id);
  if ((!out.address || !out.phone || !out.email) && invoiceIds.length) {
    const inv = await Invoice.findOne({ _id: { $in: invoiceIds } })
      .sort({ invoiceDate: -1 })
      .select('billingAddress contactMobile contactEmail')
      .lean();
    fill(inv?.billingAddress, inv?.contactMobile, inv?.contactEmail);
  }
  return out;
}

