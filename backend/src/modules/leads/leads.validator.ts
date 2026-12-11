import { z } from 'zod';
import {
  LEAD_SOURCES,
  LEAD_STATUSES,
  LOCATION_PREFERENCES,
  LEAD_DOCUMENT_TYPES,
  CONTACT_OUTCOMES,
} from './leads.model.js';
import { VENDOR_TYPES } from '../vendors/vendor.model.js';
import { crossCheck, vendorShape } from '../vendors/vendor.validator.js';

export const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid object ID');

export const STATUS_TRANSITIONS: Record<string, string[]> = {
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

export const leadQualificationSchema = z.object({
  city: z.string().trim().optional(),
  locationPreference: z.enum(LOCATION_PREFERENCES).optional(),
  campaignDuration: z.string().trim().optional(),
  startDate: z.preprocess(
    (val) => (val === '' || val === null || val === undefined ? null : val),
    z.coerce.date().nullable().optional(),
  ),
  endDate: z.preprocess(
    (val) => (val === '' || val === null || val === undefined ? null : val),
    z.coerce.date().nullable().optional(),
  ),
  numberOfSites: z.preprocess(
    (val) => (val === '' || val === null || val === undefined ? undefined : Number(val)),
    z.number().min(0).optional(),
  ),
  preferredLocations: z.string().trim().optional(),
  // User enters budget in Rupees -> convert to integer Paise
  budget: z.coerce
    .number()
    .min(0)
    .optional()
    .transform((val) => (val !== undefined && !Number.isNaN(val) ? Math.round(val * 100) : undefined)),
  targetAudience: z.string().trim().optional(),
  campaignObjective: z.string().trim().optional(),
  creativeRequirements: z.string().trim().optional(),
  notes: z.string().trim().optional(),
  lostReason: z.string().trim().optional(),
});

export const logFollowUpSchema = z.object({
  // A standard type or a custom one typed via "Manual".
  followUpType: z.string().trim().min(1, 'Interaction type is required').max(50).default('Call'),
  contactedPerson: z.string().trim().optional(),
  campaignId: z.string().trim().optional(),
  reason: z.string().trim().optional(),
  remarks: z.string().trim().optional(),
  note: z.string().trim().optional(),
  loggedAt: z.coerce.date().optional(),
  nextActionDate: z.preprocess(
    (val) => (val === '' || val === null || val === undefined ? null : val),
    z.coerce.date().nullable().optional(),
  ),
  delayResponsibility: z.string().trim().optional(),
  durationSec: z.coerce.number().min(0).optional(),
  budget: z.coerce
    .number()
    .min(0)
    .optional()
    .transform((val) => (val !== undefined && !Number.isNaN(val) ? Math.round(val * 100) : undefined)),
  secondaryContactPerson: z.string().trim().optional(),
  secondaryDesignation: z.string().trim().optional(),
  secondaryMobile: z.string().trim().optional(),
  companyAddress: z.string().trim().optional(),
  companyLocation: z.string().trim().optional(),
  email: z.string().trim().email('Invalid email').optional().or(z.literal('')),
});

export const managerApprovalSchema = z.object({
  approved: z.boolean().default(true),
  remarks: z.string().trim().optional(),
});

/**
 * Business / billing profile: the same fields and format rules as Finance
 * "Create Party" (GST, PAN, Udyam, bank). All optional on a lead.
 */
const leadPartyFields = {
  clientType: z.union([z.literal(''), z.enum(VENDOR_TYPES, { errorMap: () => ({ message: 'Pick a client type' }) })]).optional(),
  state: z.string().trim().max(80).optional(),
  ...vendorShape
    .pick({
      registrationStatus: true,
      gstNumber: true,
      panNumber: true,
      msmeRegistered: true,
      msmeNumber: true,
      udyamRegistration: true,
      paymentTerms: true,
      bankDetails: true,
    })
    .partial().shape,
};

export const createLeadSchema = z.object({
  ...leadPartyFields,
  companyName: z.string().trim().min(1, 'Company Name is required'),
  contactPerson: z.string().trim().min(1, 'Contact Person is required'),
  designation: z.string().trim().optional(),
  mobile: z.string().trim().min(1, 'Mobile is required'),
  secondaryContactPerson: z.string().trim().optional(),
  secondaryDesignation: z.string().trim().optional(),
  secondaryMobile: z.string().trim().optional(),
  companyAddress: z.string().trim().optional(),
  companyLocation: z.string().trim().optional(),
  email: z.string().trim().email('Invalid email').optional().or(z.literal('')),
  city: z.string().trim().optional().default(''),
  source: z.enum(LEAD_SOURCES).default('Manual'),
  qualification: leadQualificationSchema.optional(),
  followUpType: z.string().trim().min(1).max(50).optional(),
  reason: z.string().trim().optional(),
  remarks: z.string().trim().optional(),
  note: z.string().trim().optional(),
  nextActionDate: z.preprocess(
    (val) => (val === '' || val === null || val === undefined ? null : val),
    z.coerce.date().nullable().optional(),
  ),
  delayResponsibility: z.string().trim().optional(),
  durationSec: z.coerce.number().min(0).optional(),
});

// A1: Intake schema must never fail on unexpected fields
export const intakeLeadSchema = z
  .object({
    companyName: z.string().trim().optional(),
    contactPerson: z.string().trim().optional(),
    designation: z.string().trim().optional(),
    name: z.string().trim().optional(),
    firstName: z.string().trim().optional(),
    lastName: z.string().trim().optional(),
    first_name: z.string().trim().optional(),
    last_name: z.string().trim().optional(),
    comments: z.string().trim().optional(),
    mobile: z.string().trim().optional(),
    phone: z.string().trim().optional(),
    contactNumber: z.string().trim().optional(),
    secondaryContactPerson: z.string().trim().optional(),
    secondaryDesignation: z.string().trim().optional(),
    secondaryMobile: z.string().trim().optional(),
    companyAddress: z.string().trim().optional(),
    companyLocation: z.string().trim().optional(),
    address: z.string().trim().optional(),
    location: z.string().trim().optional(),
    email: z.string().trim().optional(),
    city: z.string().trim().optional(),
    area: z.string().trim().optional(),
    pincode: z.string().trim().optional(),
    category: z.string().trim().optional(),
    leadid: z.string().trim().optional(),
    lead_type: z.string().trim().optional(),
    leadtype: z.string().trim().optional(),
    prefix: z.string().trim().optional(),
    date: z.string().trim().optional(),
    time: z.string().trim().optional(),
    brancharea: z.string().trim().optional(),
    branchpin: z.string().trim().optional(),
    dncmobile: z.union([z.string(), z.number()]).optional(),
    dncphone: z.union([z.string(), z.number()]).optional(),
    company: z.string().trim().optional(),
    parentid: z.string().trim().optional(),
    Area: z.string().trim().optional(),
    // Inbound email fields
    from: z.string().trim().optional(),
    to: z.string().trim().optional(),
    subject: z.string().trim().optional(),
    text: z.string().trim().optional(),
    body: z.string().trim().optional(),
    message: z.string().trim().optional(),
    html: z.string().trim().optional(),
    source: z.enum(LEAD_SOURCES).optional(),
  })
  .passthrough()
  .refine(
    (data) => Boolean(
      data.mobile ||
      data.phone ||
      data.contactNumber ||
      data.from ||
      data.email ||
      data.text ||
      data.body ||
      data.message
    ),
    { message: 'Lead contact info (mobile, phone, or email/message) is required', path: ['mobile'] }
  );

export const changeStatusSchema = z.object({
  status: z.enum(LEAD_STATUSES),
  lostReason: z.string().trim().optional(),
  qualification: leadQualificationSchema.optional(),
});

export const updateLeadSchema = createLeadSchema.partial().extend({
  status: z.enum(LEAD_STATUSES).optional(),
  lostReason: z.string().trim().optional(),
  nextActionDate: z.preprocess(
    (val) => (val === '' || val === null || val === undefined ? null : val),
    z.coerce.date().nullable().optional(),
  ),
  assignedTo: z.string().nullable().optional(),
});

/** Create / update with the cross-field checks (GSTIN must contain the PAN, MSME needs a number). */
export const createLeadInputSchema = createLeadSchema.superRefine((data, ctx) =>
  crossCheck(
    {
      gstNumber: data.gstNumber,
      panNumber: data.panNumber,
      msmeRegistered: data.msmeRegistered,
      msmeNumber: data.msmeNumber,
      udyamRegistration: data.udyamRegistration,
    },
    ctx,
  ),
);
export const updateLeadInputSchema = updateLeadSchema.superRefine((data, ctx) =>
  crossCheck(
    {
      gstNumber: data.gstNumber,
      panNumber: data.panNumber,
      msmeRegistered: data.msmeRegistered,
      msmeNumber: data.msmeNumber,
      udyamRegistration: data.udyamRegistration,
    },
    ctx,
  ),
);

export const listLeadsSchema = z.object({
  page: z.coerce.number().min(1).default(1),
  limit: z.coerce.number().min(1).max(100).default(25),
  search: z.string().trim().optional(),
  status: z.enum(LEAD_STATUSES).optional(),
  city: z.string().trim().optional(),
  source: z.enum(LEAD_SOURCES).optional(),
  assignedTo: objectIdSchema.optional(),
  assignedToMe: z.coerce.boolean().optional(),
  /** Sales Manager: leads held by their team (direct reports). */
  team: z.coerce.boolean().optional(),
  unassigned: z.coerce.boolean().optional(),
  overdueOnly: z.coerce.boolean().optional(),
  sortBy: z.enum(['receivedAt', 'createdAt', 'claimedAt', 'companyName', 'source', 'nextActionDate']).optional(),
  /** yes = a follow-up has been logged (or the lead moved past New); no = still untouched */
  contacted: z.enum(['yes', 'no']).optional(),
  /** Contacted leads with this outcome (Rejected / Call Back / Not Connected / Fulfilled). */
  contactOutcome: z.enum(CONTACT_OUTCOMES).optional(),
  /** Next follow-up date: today, after today (upcoming) or before today (missed). IST days. */
  followUp: z.enum(['today', 'upcoming', 'missed']).optional(),
  /**
   * Unclaimed pool only: breached = came back after a claim breached the 24h SLA;
   * fresh = never released for an SLA breach.
   */
  slaPool: z.enum(['breached', 'fresh']).optional(),
  sortDir: z.enum(['asc', 'desc']).optional(),
  fromDate: z.coerce.date().optional(),
  toDate: z.coerce.date().optional(),
});

export const contactOutcomeSchema = z.object({
  outcome: z.enum(CONTACT_OUTCOMES),
  remark: z.string().trim().max(1000).optional(),
});

export const contactRemarkSchema = z.object({
  remark: z.string().trim().max(1000, 'Remark can be at most 1000 characters'),
});

export const uploadLeadDocumentSchema = z.object({
  documentType: z.enum(LEAD_DOCUMENT_TYPES).default('Other'),
  title: z.string().trim().min(1, 'Document title is required'),
  notes: z.string().trim().optional(),
});

