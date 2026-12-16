import type { SiteLine } from "@/modules/finance/components/AddSiteModal";

export type CampaignStatus =
  | "In Progress"
  | "Campaign Live"
  | "Campaign End"
  | "Rejected"
  | "Draft"
  | "Approved"
  | "InProgress"
  | "Completed"
  | "Complete"
  | "Cancelled";

export interface CampaignLead {
  _id: string;
  name?: string;
  company?: string;
  companyName?: string;
  contactPerson?: string;
  email?: string;
  phone?: string;
  mobile?: string;
  city?: string;
  assignedTo?: string | { _id: string; name?: string; email?: string; role?: string };
}

export interface CampaignQuotation {
  _id: string;
  quoteNumber?: string;
  total?: number;
  sites?: unknown[];
}

export interface CampaignManager {
  _id: string;
  name?: string;
  email?: string;
  role?: string;
}

/** A site (ATR) linked to a campaign, as the campaign API returns it. */
/** A site card from the campaign form's "Add Site" popup (same as on invoices). */
export type CampaignSiteItem = SiteLine;

export interface CampaignSite {
  _id: string;
  atrNo?: string;
  location?: string;
  city?: string;
  state?: string;
  mediaType?: string;
  quantity?: number;
  vendorName?: string;
  availability?: string;
  startDate?: string | null;
  endDate?: string | null;
}

export interface Campaign {
  _id: string;

  campaignCode: string;

  name: string;

  leadId?:
    | string
    | CampaignLead
    | null;

  /* Manually typed client name (when not linked to a lead). */
  clientName?: string;

  /*
   * Quotation is optional.
   * A campaign can exist without a quotation.
   */
  quotationId?:
    | string
    | CampaignQuotation
    | null;

  quotationNo?: string;

  quotationName?: string;

  piNo?: string;

  state?: string;

  city: string;

  startDate: string;

  endDate: string;

  siteIds:
    | string[]
    | CampaignSite[];

  contractedValue: number;

  mediaType?: CampaignMediaType;

  /** Optional site cards; an invoice linked to the campaign loads them as its lines. */
  siteItems?: CampaignSiteItem[];

  status: CampaignStatus;

  assignedManager?:
    | string
    | CampaignManager
    | null;

  rejectionReason?: string;

  isPowUpdated?: boolean;

  powUpdatedAt?: string;

  createdAt: string;

  updatedAt: string;
}

export interface CampaignFilters {
  search?: string;
  leadId?: string;
  status?: CampaignStatus;
  state?: string;
  city?: string;
  manager?: string;
  startDate?: string;
  endDate?: string;
  myCampaigns?: boolean;
  agentId?: string;
  tab?: "all" | "live" | "closed" | "renewals";
}

export interface LeadOption {
  _id: string;
  companyName: string;
  contactPerson?: string;
  email?: string;
  mobile?: string;
  city?: string;
}

export interface ManagerOption {
  _id: string;
  name: string;
  email?: string;
  role?: string;
}

export interface CreateCampaignPayload {
  name: string;

  /* Existing lead, or null when a manual client name is used. */
  leadId?: string | null;

  clientName?: string;

  quotationId?: string;

  quotationNo?: string;

  quotationName?: string;

  piNo?: string;

  state?: string;

  city: string;

  startDate: string;

  endDate: string;

  siteIds?: string[];

  contractedValue: number;

  mediaType?: CampaignMediaType;

  /** Optional site cards; an invoice linked to the campaign loads them as its lines. */
  siteItems?: CampaignSiteItem[];

  status: CampaignStatus;

  assignedManager?: string;
}

export interface CampaignListResponse {
  success: boolean;

  data: Campaign[];

  pagination?: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface CampaignResponse {
  success: boolean;

  data: Campaign;
}
/** ATL (above the line) or BTL (below the line). */
export type CampaignMediaType = "ATL" | "BTL";
