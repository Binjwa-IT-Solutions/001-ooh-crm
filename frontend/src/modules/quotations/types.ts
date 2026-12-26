export type QuotationStatus = 'Draft' | 'Sent' | 'Accepted' | 'Rejected' | 'Expired';

export interface QuotationLineItem {
  /** null for a site typed in by hand — `description` then holds its name. */
  siteId?: string | { _id?: string; code?: string; siteCode?: string; city?: string; type?: string; address?: string } | null;
  description?: string;
  /** Optional free-text description of the site. */
  siteDescription?: string;
  /** Free-text size, e.g. "20 x 10 ft" (height x length). */
  size?: string;
  /** Total rate for the line's duration, in paise (not per day). */
  rate?: number | null;
  /** Legacy quotes only: per-day rate in paise (priced as days × ratePerDay). */
  ratePerDay?: number | null;
  startDate?: string | null;
  endDate?: string | null;
  /** Optional duration in days. */
  days?: number | null;
  discountPercent?: number;
  taxPercent?: number;
  amount: number; // paise
}

/** Line price before discount, in paise: the total `rate`, or days × ratePerDay on old quotes. */
export function lineBaseAmount(line: Pick<QuotationLineItem, 'rate' | 'ratePerDay' | 'days'>): number {
  if (line.rate !== undefined && line.rate !== null) return line.rate;
  return (line.days || 0) * (line.ratePerDay || 0);
}

/** "30 Days", or "—" when no duration was given. */
export function durationLabel(days?: number | null): string {
  return days ? `${days} Day${days === 1 ? '' : 's'}` : '—';
}

/** Client address for display: street address, then city and state (no repeats); "-" when empty. */
export function clientFullAddress(q: { clientAddress?: string; clientCity?: string; clientState?: string }): string {
  const address = (q.clientAddress || '').trim();
  const lower = address.toLowerCase();
  const place = [q.clientCity, q.clientState]
    .map((p) => (p || '').trim())
    .filter((p) => p && !lower.includes(p.toLowerCase()))
    .join(', ');
  return [address, place].filter(Boolean).join(', ') || '-';
}

export interface BankDetails {
  bankName?: string;
  accountName?: string;
  accountNumber?: string;
  ifscCode?: string;
  branch?: string;
}

export interface Quotation {
  id: string;
  _id?: string;
  quoteNumber: string;
  leadId?: string | { _id?: string; companyName?: string; contactPerson?: string; email?: string; mobile?: string };
  clientName?: string;
  clientContactPerson?: string;
  clientEmail?: string;
  clientPhone?: string;
  clientGstin?: string;
  clientAddress?: string;
  clientCity?: string;
  clientState?: string;
  isInterState?: boolean;
  notes?: string;
  terms?: string[];
  bankDetails?: BankDetails;
  signatureImage?: string;
  /** true = print no signature on this quote */
  hideSignature?: boolean;
  /** Company stamp (public proposal payload) */
  stampImage?: string | null;
  signatoryName?: string;
  signatoryDesignation?: string;
  sites: QuotationLineItem[];
  subtotal: number; // paise
  taxPercent: number;
  taxAmount: number; // paise
  total: number; // paise
  validUntil: string;
  status: QuotationStatus;
  pdfKey?: string;
  sentAt?: string | null;
  sentTo?: string | null;
  trackingToken?: string | null;
  viewedAt?: string | null;
  acceptedAt?: string | null;
  rejectedAt?: string | null;
  rejectionReason?: string | null;
  createdAt?: string;
  updatedAt?: string;
  createdBy?: string | { _id?: string; name?: string; email?: string; role?: string };
}

export interface QuotationStats {
  totalQuotedValue: number;
  totalCount: number;
  awaitingValue: number;
  awaitingCount: number;
  acceptedValue: number;
  acceptedCount: number;
  draftValue: number;
  draftCount: number;
}

export interface QuotationsListResponse {
  quotations: Quotation[];
  meta: {
    total: number;
    page: number;
    limit: number;
  };
}

export interface QuotationFilters {
  page?: number;
  limit?: number;
  search?: string;
  status?: string;
  leadId?: string;
  agentId?: string;
  createdBy?: string;
  /** Sales Manager: quotations created by their team (direct reports). */
  team?: boolean;
}

export interface CreateQuotationLineInput {
  /** Omit for a site typed in by hand; `description` then carries its name. */
  siteId?: string;
  description?: string;
  /** Optional free-text description of the site. */
  siteDescription?: string;
  size?: string;
  /** Total rate for the duration, in rupees (not per day). */
  rate: number;
  /** Optional duration in days. */
  days?: number | null;
  discountPercent?: number;
  taxPercent?: number;
  startDate?: string | null;
  endDate?: string | null;
}

export interface CreateQuotationFormValues {
  leadId?: string;
  /** Finance: a saved party or lead picked on the invoice-style form. */
  partyId?: string;
  clientName?: string;
  clientContactPerson?: string;
  clientEmail?: string;
  clientPhone?: string;
  clientGstin?: string;
  clientAddress?: string;
  clientCity?: string;
  clientState?: string;
  isInterState?: boolean;
  taxPercent?: number;
  taxAmount?: number;
  notes?: string;
  terms?: string[];
  bankDetails?: BankDetails;
  signatureImage?: string;
  /** true = print no signature on this quote */
  hideSignature?: boolean;
  /** Company stamp (public proposal payload) */
  stampImage?: string | null;
  signatoryName?: string;
  signatoryDesignation?: string;
  validUntil?: string;
  sites: CreateQuotationLineInput[];
}

export interface PublicProposalSite {
  siteCode: string;
  description?: string;
  siteDescription?: string;
  size?: string;
  city: string;
  type: string;
  startDate?: string | null;
  endDate?: string | null;
  days?: number | null;
  /** Total rate for the line's duration. */
  rateRupees: number;
  discountPercent?: number;
  taxPercent?: number;
  amountRupees: number;
}

export interface PublicProposalView {
  quoteNumber: string;
  clientName: string;
  clientContactPerson?: string;
  clientEmail: string;
  clientPhone?: string;
  clientAddress?: string;
  clientCity?: string;
  clientState?: string;
  clientGstin?: string;
  isInterState?: boolean;
  sites: PublicProposalSite[];
  subtotalRupees: number;
  taxPercent: number;
  taxAmountRupees: number;
  totalRupees: number;
  validUntil: string;
  status: QuotationStatus;
  terms?: string[];
  bankDetails?: BankDetails;
  /** The admin-set company bank + UPI QR (null when not set). */
  documentBank?: import('@/shared/company-profile').DocumentBank | null;
  signatoryName?: string;
  signatoryDesignation?: string;
  viewedAt?: string | null;
  acceptedAt?: string | null;
  rejectedAt?: string | null;
  rejectionReason?: string | null;
  pdfUrl?: string | null;
}
