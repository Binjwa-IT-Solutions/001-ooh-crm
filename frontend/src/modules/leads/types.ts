export type LeadSource =
  | 'JustDial'
  | 'Website'
  | 'WhatsApp'
  | 'Facebook'
  | 'Instagram'
  | 'Email'
  | 'Referral'
  | 'Manual'
  /** A party Finance created on the invoice form (shown as a Won lead). */
  | 'Finance';

export type LeadStatus =
  | 'New'
  | 'Contacted'
  | 'Interested'
  | 'Qualified'
  | 'Proposal Sent'
  | 'Negotiation'
  | 'Won'
  | 'Lost'
  | 'Duplicate'
  | 'duplicate'
  | 'Rejected';

/** Outcome of contacting a lead (sub-status shown under "Contacted"). */
export const CONTACT_OUTCOMES = ['Rejected', 'Call Back', 'Not Connected', 'Fulfilled', 'Future Prospect'] as const;
export type ContactOutcome = (typeof CONTACT_OUTCOMES)[number];

/** Badge colours for each contact outcome (leads list + lead details). */
export const CONTACT_OUTCOME_STYLES: Record<ContactOutcome, string> = {
  Rejected: 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300',
  'Call Back': 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300',
  'Not Connected': 'border-slate-300 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
  Fulfilled: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300',
  'Future Prospect': 'border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-800 dark:bg-violet-950/50 dark:text-violet-300',
};

export const STATUS_TRANSITIONS: Record<string, LeadStatus[]> = {
  New: ['Contacted', 'Lost', 'Rejected'],
  Contacted: ['Interested', 'Lost', 'Rejected'],
  Interested: ['Qualified', 'Lost'],
  Qualified: ['Proposal Sent', 'Negotiation', 'Lost'],
  'Proposal Sent': ['Negotiation', 'Won', 'Lost'],
  Negotiation: ['Won', 'Lost'],
  Won: [],
  Lost: [],
  Duplicate: [],
  duplicate: [],
  Rejected: ['New'],
};

export type LocationPreference = 'Airport' | 'Highway' | 'Mall' | 'Metro' | 'Other';

export const FOLLOW_UP_TYPES = ['Call', 'Meeting', 'WhatsApp', 'Email', 'Visit', 'Other'] as const;
/** One of FOLLOW_UP_TYPES (suggested), or any custom type the user types in. */
export type FollowUpType = string;

/** Suggestions for "Delay Responsibility"; any typed text is also accepted. */
export const DELAY_RESPONSIBILITIES = [
  'Agent / Sales Rep',
  'Client Delay',
  'Operations / Media Site',
  'Management Review',
] as const;

export const FOLLOW_UP_REASONS = [
  'Requirement Gathering',
  'Quotation Review',
  'Rate Negotiation',
  'Payment Follow-up',
  'Design / Creative',
  'General Follow-up',
] as const;
export type FollowUpReason = (typeof FOLLOW_UP_REASONS)[number];

export interface LeadQualification {
  city?: string;
  locationPreference?: LocationPreference;
  campaignDuration?: string;
  startDate?: string | null;
  endDate?: string | null;
  numberOfSites?: number;
  preferredLocations?: string;
  budget?: number; // integer paise
  targetAudience?: string;
  campaignObjective?: string;
  creativeRequirements?: string;
  notes?: string;
  lostReason?: string;
}

export interface ManagerApproval {
  approved: boolean;
  approvedBy?: any;
  approvedAt?: string | null;
  remarks?: string;
}

export interface FollowUpLog {
  user?: any;
  campaignId?: string | null;
  followUpType?: FollowUpType;
  contactedPerson?: string;
  reason?: string;
  remarks?: string;
  note?: string;
  nextActionDate?: string | null;
  delayResponsibility?: string;
  durationSec?: number;
  createdAt: string;
}

export interface ActivityItem {
  type: 'status_change' | 'call_log' | 'follow_up' | 'manager_review' | 'quotation' | 'booking' | 'campaign_event';
  from?: string;
  to?: string;
  reason?: string;
  changedBy?: any;
  user?: any;
  campaignId?: string;
  campaignName?: string;
  note?: string;
  remarks?: string;
  followUpType?: FollowUpType;
  contactedPerson?: string;
  nextActionDate?: string | null;
  delayResponsibility?: string;
  approved?: boolean;
  durationSec?: number;
  cycle?: number;
  amount?: number;
  referenceCode?: string;
  timestamp: string;
}

export const LEAD_DOCUMENT_TYPES = [
  'GST Certificate',
  'PAN Card',
  'Purchase Order (PO)',
  'Client Agreement',
  'Creative Artwork',
  'Brand Guidelines',
  'Payment Proof',
  'Other',
] as const;
export type LeadDocumentType = (typeof LEAD_DOCUMENT_TYPES)[number];

export interface LeadDocument {
  _id: string;
  id?: string;
  documentType: LeadDocumentType;
  title: string;
  originalName: string;
  fileKey: string;
  fileUrl?: string;
  fileSize?: number;
  mimeType?: string;
  uploadedBy?: { _id: string; name: string; email: string };
  uploadedAt: string;
  notes?: string;
}

/** Client bank account on a lead (same fields as a Finance party). */
export interface LeadBankDetails {
  accountHolder?: string;
  bankName?: string;
  accountNumber?: string;
  ifsc?: string;
  branch?: string;
}

/** The Finance party (Create Party on the invoice form) a lead mirrors. */
export interface LeadParty {
  _id: string;
  name: string;
  status?: 'Active' | 'Inactive' | 'Blacklist';
  permanentAddress?: string;
  billingSameAsPermanent?: boolean;
  billingAddress?: string;
  citiesServed?: string[];
  primaryContact?: { name?: string; email?: string; phone?: string };
  documents?: Array<{ _id?: string; type: string; name: string; url?: string }>;
  createdAt?: string;
  createdBy?: { _id: string; name?: string; email?: string } | null;
}

export interface Lead {
  id: string;
  _id?: string;
  companyName: string;
  contactPerson: string;
  designation?: string;
  mobile: string;
  secondaryContactPerson?: string;
  secondaryDesignation?: string;
  secondaryMobile?: string;
  companyAddress?: string;
  companyLocation?: string;
  email?: string;
  city?: string;
  source: LeadSource;
  status: LeadStatus;
  /** Business / billing profile — same fields as Finance "Create Party". companyAddress = GST address. */
  clientType?: string;
  registrationStatus?: 'Registered' | 'Unregistered' | 'Pending';
  state?: string;
  gstNumber?: string;
  panNumber?: string;
  msmeRegistered?: boolean;
  msmeNumber?: string;
  udyamRegistration?: string;
  paymentTerms?: string;
  bankDetails?: LeadBankDetails;
  /** Set (and populated on the detail page) when this lead mirrors a Finance party. */
  partyId?: string | LeadParty | null;
  /** Who created the lead (populated on the detail page). */
  createdBy?: string | { _id: string; name?: string; email?: string } | null;
  rawPayload?: Record<string, any>;
  receivedAt: string;
  assignedTo?: any;
  notifiedAt?: string | null;
  claimedBy?: any;
  claimedAt?: string | null;
  rejectedBy?: any;
  rejectedAt?: string | null;
  firstResponseAt?: string | null;
  contactOutcome?: ContactOutcome | null;
  contactRemark?: string;
  contactOutcomeAt?: string | null;
  firstCallAt?: string | null;
  qualifiedAt?: string | null;
  slaTimerEnd?: string | null;
  /** Last time a claim breached the 24h SLA and the lead went back to the pool. */
  slaReleasedAt?: string | null;
  slaReleasedFrom?: string | { _id?: string; name?: string } | null;
  slaReleaseCount?: number;
  /** Last hand-over via Employees → Transfer work (names stored as text). */
  transfer?: {
    fromUserId?: string | null;
    fromName?: string;
    toUserId?: string | null;
    toName?: string;
    byUserId?: string | null;
    byName?: string;
    at?: string | null;
  } | null;
  nextActionDate?: string | null;
  managerApproval?: ManagerApproval | null;
  statusHistory?: Array<{ from?: string; to: string; changedBy?: any; reason?: string; cycle?: number; changedAt: string }>;
  callLogs?: FollowUpLog[];
  qualification?: LeadQualification;
  documents?: LeadDocument[];
  cycle?: number;
  createdAt: string;
  updatedAt: string;
}

export interface LeadListResponse {
  leads: Lead[];
  data: Lead[];
  meta: {
    total: number;
    page: number;
    limit: number;
  };
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export type LeadsListResponse = LeadListResponse;

export interface LeadListQuery {
  source?: LeadSource | '';
  status?: LeadStatus | '';
  city?: string;
  page?: number;
  pageSize?: number;
  limit?: number;
  search?: string;
  assignedTo?: string;
  assignedToMe?: boolean;
  /** Sales Manager: leads held by their team (direct reports). */
  team?: boolean;
  unassigned?: boolean;
  overdueOnly?: boolean;
  fromDate?: string;
  toDate?: string;
  sortBy?: 'receivedAt' | 'createdAt' | 'claimedAt' | 'companyName' | 'source' | 'nextActionDate';
  /** yes = a follow-up has been logged; no = not contacted yet */
  contacted?: 'yes' | 'no';
  /** Contacted leads with this outcome. */
  contactOutcome?: ContactOutcome | '';
  /** Next follow-up: today, upcoming (after today) or missed (before today). */
  followUp?: 'today' | 'upcoming' | 'missed' | '';
  /** Unclaimed pool: breached = returned after a breached claim; fresh = never. */
  slaPool?: 'breached' | 'fresh' | '';
  sortDir?: 'asc' | 'desc';
}

/** True when the lead came back to the pool because a claim breached the 24h SLA. */
export function wasSlaReleased(lead: Pick<Lead, 'slaReleasedAt' | 'statusHistory'>): boolean {
  if (lead.slaReleasedAt) return true;
  // Leads released before slaReleasedAt existed only carry it in their history.
  return (lead.statusHistory ?? []).some((h) => h.reason?.startsWith('Auto-released to Unclaimed pool'));
}

export type LeadFilters = LeadListQuery;

export interface LeadFormValues {
  companyName: string;
  contactPerson: string;
  designation?: string;
  mobile: string;
  secondaryContactPerson?: string;
  secondaryDesignation?: string;
  secondaryMobile?: string;
  companyAddress?: string;
  companyLocation?: string;
  email: string;
  city: string;
}

export type CallOutcome = 'Connected' | 'Busy' | 'Left Message' | 'No Answer';

export interface LogCallValues {
  outcome?: CallOutcome;
  followUpType?: FollowUpType;
  contactedPerson?: string;
  campaignId?: string;
  reason?: string;
  remarks?: string;
  note?: string;
  loggedAt?: string;
  nextActionDate?: string | null;
  delayResponsibility?: string;
  durationSec?: number;
  budget?: number;
  secondaryContactPerson?: string;
  secondaryDesignation?: string;
  secondaryMobile?: string;
  companyAddress?: string;
  companyLocation?: string;
  email?: string;
}
