export type LeadSource =
  | 'JustDial'
  | 'Website'
  | 'WhatsApp'
  | 'Facebook'
  | 'Instagram'
  | 'Email'
  | 'Referral'
  | 'Manual';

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
export const CONTACT_OUTCOMES = ['Rejected', 'Call Back', 'Not Connected', 'Fulfilled'] as const;
export type ContactOutcome = (typeof CONTACT_OUTCOMES)[number];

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
