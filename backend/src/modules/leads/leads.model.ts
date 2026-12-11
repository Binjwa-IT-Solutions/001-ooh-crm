import mongoose, { Schema, Types } from 'mongoose';
import { basePlugin, BaseDocument } from '../../core/db/basePlugin.js';

export const LEAD_SOURCES = [
  'JustDial',
  'Website',
  'WhatsApp',
  'Facebook',
  'Instagram',
  'Email',
  'Referral',
  'Manual',
  // A party Finance created on the invoice form (Create Party) — mirrored as a Won lead.
  'Finance',
] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];

export const LEAD_STATUSES = [
  'New',
  'Contacted',
  'Interested',
  'Qualified',
  'Proposal Sent',
  'Negotiation',
  'Won',
  'Lost',
  'Duplicate',
  'duplicate',
  'Rejected',
] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

/** Outcome of contacting a lead (sub-status shown under "Contacted"). */
export const CONTACT_OUTCOMES = ['Rejected', 'Call Back', 'Not Connected', 'Fulfilled', 'Future Prospect'] as const;
export type ContactOutcome = (typeof CONTACT_OUTCOMES)[number];

export const LOCATION_PREFERENCES = ['Airport', 'Highway', 'Mall', 'Metro', 'Other'] as const;
export type LocationPreference = (typeof LOCATION_PREFERENCES)[number];

export const FOLLOW_UP_TYPES = ['Call', 'Meeting', 'WhatsApp', 'Email', 'Visit', 'Other'] as const;
/** One of FOLLOW_UP_TYPES (suggested in the UI), or a custom type typed in manually. */
export type FollowUpType = string;

export const FOLLOW_UP_REASONS = [
  'Requirement Gathering',
  'Quotation Review',
  'Rate Negotiation',
  'Payment Follow-up',
  'Design / Creative',
  'General Follow-up',
] as const;
export type FollowUpReason = (typeof FOLLOW_UP_REASONS)[number];

export interface ILeadStatusHistory {
  from?: string;
  to: string;
  changedBy?: Types.ObjectId | null;
  reason?: string;
  changedAt: Date;
  cycle?: number;
}

export interface IFollowUpLog {
  user?: Types.ObjectId | null;
  campaignId?: Types.ObjectId | null;
  followUpType?: FollowUpType;
  contactedPerson?: string;
  reason?: string;
  remarks?: string;
  note?: string;
  nextActionDate?: Date | null;
  delayResponsibility?: string;
  durationSec?: number;
  createdAt: Date;
}

export interface IManagerApproval {
  approved: boolean;
  approvedBy?: Types.ObjectId | null;
  approvedAt?: Date | null;
  remarks?: string;
}

export interface ILeadQualification {
  city?: string;
  locationPreference?: LocationPreference;
  campaignDuration?: string;
  startDate?: Date | null;
  endDate?: Date | null;
  numberOfSites?: number;
  preferredLocations?: string;
  budget?: number; // Integer paise
  targetAudience?: string;
  campaignObjective?: string;
  creativeRequirements?: string;
  notes?: string;
  lostReason?: string;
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

export interface ILeadDocument {
  _id?: Types.ObjectId;
  documentType: LeadDocumentType;
  title: string;
  originalName: string;
  fileKey: string;
  fileUrl?: string;
  fileSize?: number;
  mimeType?: string;
  uploadedBy?: Types.ObjectId | null;
  uploadedAt: Date;
  notes?: string;
}

/** Client bank account (optional), same fields as a Finance party. */
export interface ILeadBankDetails {
  accountHolder?: string;
  bankName?: string;
  accountNumber?: string;
  ifsc?: string;
  branch?: string;
}

export interface ILead extends BaseDocument {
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
  /**
   * Business / billing profile: the same fields as Finance "Create Party", so a
   * lead carries everything an invoice needs. companyAddress is the permanent
   * (GST) address.
   */
  clientType?: string;
  registrationStatus?: 'Registered' | 'Unregistered' | 'Pending';
  state?: string;
  gstNumber?: string;
  panNumber?: string;
  msmeRegistered?: boolean;
  msmeNumber?: string;
  udyamRegistration?: string;
  /** "Net 30", "Net 45" or custom terms. */
  paymentTerms?: string;
  bankDetails?: ILeadBankDetails;
  /** Set when this lead mirrors a Finance party (Create Party on the invoice form). */
  partyId?: Types.ObjectId | null;
  rawPayload?: Record<string, any>;
  assignedTo?: Types.ObjectId | null;
  claimedBy?: Types.ObjectId | null;
  claimedAt?: Date | null;
  rejectedBy?: Types.ObjectId | null;
  rejectedAt?: Date | null;
  notifiedAt?: Date | null;
  qualifiedAt?: Date | null;
  slaTimerEnd?: Date | null;
  /** Last time the 24h claim SLA was breached and the lead went back to the pool. */
  slaReleasedAt?: Date | null;
  /** Who had claimed it when it was released. */
  slaReleasedFrom?: Types.ObjectId | null;
  /** How many times the lead has been released for an SLA breach. */
  slaReleaseCount?: number;
  /**
   * Last hand-over via Employees → Transfer work. Names are stored as text so
   * they still read correctly after the previous owner is permanently deleted.
   */
  transfer?: {
    fromUserId?: Types.ObjectId | null;
    fromName?: string;
    toUserId?: Types.ObjectId | null;
    toName?: string;
    byUserId?: Types.ObjectId | null;
    byName?: string;
    at?: Date | null;
  } | null;
  nextActionDate?: Date | null;
  receivedAt?: Date | null;
  firstCallAt?: Date | null;
  firstResponseAt?: Date | null;
  /** Latest result of contacting this lead, with an optional remark. */
  contactOutcome?: ContactOutcome | null;
  contactRemark?: string;
  contactOutcomeAt?: Date | null;
  callLogs?: IFollowUpLog[];
  qualification?: ILeadQualification;
  managerApproval?: IManagerApproval;
  statusHistory?: ILeadStatusHistory[];
  documents?: ILeadDocument[];
  cycle?: number;
}

const statusHistorySchema = new Schema<ILeadStatusHistory>(
  {
    from: { type: String, trim: true },
    to: { type: String, required: true, trim: true },
    changedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    reason: { type: String, trim: true },
    changedAt: { type: Date, default: Date.now },
    cycle: { type: Number, default: 1 },
  },
  { _id: false },
);

const followUpLogSchema = new Schema<IFollowUpLog>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    campaignId: { type: Schema.Types.ObjectId, ref: 'Campaign', default: null },
    followUpType: { type: String, trim: true, maxlength: 50, default: 'Call' },
    contactedPerson: { type: String, trim: true },
    reason: { type: String, trim: true },
    remarks: { type: String, trim: true },
    note: { type: String, trim: true },
    nextActionDate: { type: Date, default: null },
    delayResponsibility: { type: String, trim: true },
    durationSec: { type: Number, min: 0 },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const managerApprovalSchema = new Schema<IManagerApproval>(
  {
    approved: { type: Boolean, default: false },
    approvedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    approvedAt: { type: Date, default: null },
    remarks: { type: String, trim: true },
  },
  { _id: false },
);

const qualificationSchema = new Schema<ILeadQualification>(
  {
    city: { type: String, trim: true },
    locationPreference: { type: String, enum: LOCATION_PREFERENCES },
    campaignDuration: { type: String, trim: true },
    startDate: { type: Date, default: null },
    endDate: { type: Date, default: null },
    numberOfSites: { type: Number, min: 0 },
    preferredLocations: { type: String, trim: true },
    budget: { type: Number, min: 0 }, // Integer paise
    targetAudience: { type: String, trim: true },
    campaignObjective: { type: String, trim: true },
    creativeRequirements: { type: String, trim: true },
    notes: { type: String, trim: true },
    lostReason: { type: String, trim: true },
  },
  { _id: false },
);

const leadDocumentSchema = new Schema<ILeadDocument>(
  {
    documentType: {
      type: String,
      enum: LEAD_DOCUMENT_TYPES,
      default: 'Other',
      required: true,
    },
    title: { type: String, required: true, trim: true },
    originalName: { type: String, required: true, trim: true },
    fileKey: { type: String, required: true, trim: true },
    fileUrl: { type: String, trim: true },
    fileSize: { type: Number },
    mimeType: { type: String },
    uploadedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    uploadedAt: { type: Date, default: Date.now },
    notes: { type: String, trim: true },
  },
  { _id: true },
);

const leadBankSchema = new Schema<ILeadBankDetails>(
  {
    accountHolder: { type: String, trim: true },
    bankName: { type: String, trim: true },
    accountNumber: { type: String, trim: true },
    ifsc: { type: String, trim: true, uppercase: true },
    branch: { type: String, trim: true },
  },
  { _id: false },
);

const leadSchema = new Schema<ILead>({
  companyName: { type: String, required: true, trim: true },
  contactPerson: { type: String, required: true, trim: true },
  designation: { type: String, trim: true },
  mobile: { type: String, required: true, trim: true, index: true },
  secondaryContactPerson: { type: String, trim: true },
  secondaryDesignation: { type: String, trim: true },
  secondaryMobile: { type: String, trim: true },
  companyAddress: { type: String, trim: true },
  companyLocation: { type: String, trim: true },
  email: { type: String, trim: true, lowercase: true },
  city: { type: String, trim: true },
  source: { type: String, enum: LEAD_SOURCES, required: true },
  clientType: { type: String, trim: true },
  registrationStatus: { type: String, enum: ['Registered', 'Unregistered', 'Pending'] },
  state: { type: String, trim: true },
  gstNumber: { type: String, trim: true, uppercase: true },
  panNumber: { type: String, trim: true, uppercase: true },
  msmeRegistered: { type: Boolean, default: false },
  msmeNumber: { type: String, trim: true },
  udyamRegistration: { type: String, trim: true, uppercase: true },
  paymentTerms: { type: String, trim: true },
  bankDetails: { type: leadBankSchema, default: undefined },
  partyId: { type: Schema.Types.ObjectId, ref: 'Client', default: null, index: true },
  status: { type: String, enum: LEAD_STATUSES, default: 'New', index: true },
  rawPayload: { type: Schema.Types.Mixed, default: null },
  assignedTo: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  claimedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  claimedAt: { type: Date, default: null },
  rejectedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null, index: true },
  rejectedAt: { type: Date, default: null },
  notifiedAt: { type: Date, default: null },
  qualifiedAt: { type: Date, default: null },
  slaTimerEnd: { type: Date, default: null },
  slaReleasedAt: { type: Date, default: null },
  slaReleasedFrom: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  slaReleaseCount: { type: Number, default: 0 },
  transfer: {
    type: new Schema(
      {
        fromUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
        fromName: { type: String, trim: true },
        toUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
        toName: { type: String, trim: true },
        byUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
        byName: { type: String, trim: true },
        at: { type: Date, default: null },
      },
      { _id: false },
    ),
    default: null,
  },
  nextActionDate: { type: Date, default: null, index: true },
  qualification: { type: qualificationSchema, default: {} },
  managerApproval: { type: managerApprovalSchema, default: null },
  receivedAt: { type: Date, default: Date.now },
  firstCallAt: { type: Date, default: null },
  firstResponseAt: { type: Date, default: null },
  contactOutcome: { type: String, enum: [...CONTACT_OUTCOMES, null], default: null, index: true },
  contactRemark: { type: String, trim: true, default: '' },
  contactOutcomeAt: { type: Date, default: null },
  statusHistory: { type: [statusHistorySchema], default: [] },
  callLogs: { type: [followUpLogSchema], default: [] },
  documents: { type: [leadDocumentSchema], default: [] },
  cycle: { type: Number, default: 1, min: 1 },
});

// My Leads is sorted by claim time ("most recently claimed first")
leadSchema.index({ assignedTo: 1, claimedAt: -1 });

leadSchema.plugin(basePlugin);

export const Lead = mongoose.model<ILead>('Lead', leadSchema);
