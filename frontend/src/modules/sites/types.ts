export type MediaType =
  | "Billboard"
  | "Hoarding"
  | "Transit"
  | "Metro"
  | "Airport"
  | "Mall"
  | "Digital"
  | "Other";

export type AvailabilityStatus =
  | "Plan Received"
  | "On Boarding"
  | "Media Booking"
  | "Negotiation"
  | "Available"
  | "Request Send"
  | "Request"
  | "Send"
  | "Booked"
  | (string & {});

export type MediaPlanStatus =
  | "On Call"
  | "On Mail"
  | "WhatsApp"
  | "Manual"
  | "Draft"
  | "Pending"
  | "Approved"
  | "Rejected"
  | (string & {});

export type ATRStatus = MediaPlanStatus;

export interface Site {
  _id: string;
  id?: string;

  clientName: string;

  salesPersonName?: string;
  salesPersonContact?: string;

  state?: string;
  city: string;
  location?: string;

  mediaType: MediaType;
  quantity: number;

  /** Only on older ATRs — the form no longer asks for dates. */
  startDate?: string | null;
  endDate?: string | null;
  /** Days; optional. */
  duration?: number | null;

  vendorName: string;
  vendorId?: string;
  vendorContact?: string;
  /** true = the vendor had to be found for this ATR; false = existing vendor. */
  vendorSearchRequired?: boolean;

  availability: AvailabilityStatus;

  status: MediaPlanStatus;

  atrNo?: string;

  code?: string;
  siteCode?: string;
  address?: string;

  gps?: {
    lat: number;
    lng: number;
  };

  sizeWidth?: number;
  sizeHeight?: number;
  baseCostPerDay?: number;

  photos?: string[];

  /** Who filled the ATR (missing on older ATRs). */
  createdBy?: string | null;
  createdByName?: string;
  createdByRole?: string;
  /** Sales / Operations tab; null on ATRs from before the split. */
  atrTeam?: AtrTeam | null;

  createdAt?: string;
  updatedAt?: string;
}

export interface CreateSiteData {
  clientName: string;

  salesPersonName?: string;
  salesPersonContact?: string;

  state?: string;
  city: string;
  /** Optional. */
  location?: string;

  mediaType: MediaType;
  quantity: number;

  startDate?: string | null;
  endDate?: string | null;
  /** Days; optional (null = not set). */
  duration?: number | null;

  vendorName: string;
  vendorId?: string;
  vendorContact?: string;
  vendorSearchRequired?: boolean;
  /** Admin / General Manager only — sales and ops roles always file under their own team. */
  atrTeam?: AtrTeam;

  availability: AvailabilityStatus;

  status: MediaPlanStatus;

  atrNo?: string;
}

export type AtrTeam = "sales" | "operations";

export type UpdateSiteData =
  Partial<CreateSiteData>;

export interface SiteFilters {
  search?: string;

  state?: string;
  city?: string;

  vendorName?: string;
  salesPersonName?: string;

  mediaType?: MediaType;

  availability?: AvailabilityStatus;

  status?: MediaPlanStatus;
}