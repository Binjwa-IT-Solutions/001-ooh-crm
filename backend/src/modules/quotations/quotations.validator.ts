import { z } from 'zod';

const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid id');

export const quotationLineSchema = z.object({
  // Optional: a site typed in by hand has no id, only its name in `description`.
  siteId: z.preprocess(
    (val) => (val === '' || val === null ? undefined : val),
    objectId.optional(),
  ),
  description: z.string().trim().max(300).optional(),
  /** Optional free-text note about the site (location details, visibility, lighting…). */
  siteDescription: z.string().trim().max(1000).optional(),
  size: z.string().trim().max(60).optional(),
  // Total rate for the line's duration, in rupees (server converts to paise). Not multiplied by days.
  rate: z.preprocess(
    (val) => (val === '' || val === null ? undefined : val),
    z.coerce.number().min(0, 'Rate cannot be negative').optional(),
  ),
  // Legacy clients: per-day rate in rupees; converted to a total rate (× days) on save.
  ratePerDay: z.preprocess(
    (val) => (val === '' || val === null ? undefined : val),
    z.coerce.number().min(0).optional(),
  ),
  // Optional duration in days (descriptive only).
  days: z.preprocess(
    (val) => (val === '' || val === null || val === 0 || val === '0' ? undefined : val),
    z.coerce.number().int('Duration must be whole days').min(1, 'Duration must be at least 1 day').optional(),
  ),
  startDate: z.preprocess(
    (val) => (val === '' || val === null || val === undefined ? undefined : val),
    z.coerce.date().optional(),
  ),
  endDate: z.preprocess(
    (val) => (val === '' || val === null || val === undefined ? undefined : val),
    z.coerce.date().optional(),
  ),
  discountPercent: z.coerce.number().min(0).max(100).optional().default(0),
  taxPercent: z.coerce.number().min(0).max(100).optional().default(18),
}).refine((line) => Boolean(line.siteId || line.description), {
  message: 'Choose a media site or type its name',
  path: ['siteId'],
}).refine((line) => line.rate !== undefined || line.ratePerDay !== undefined, {
  message: 'Enter the rate for this site',
  path: ['rate'],
});

export const createQuotationSchema = z.object({
  /** The lead the quotation is for. Finance sends `partyId` instead (a saved party or a lead). */
  leadId: objectId.optional(),
  partyId: objectId.optional(),
  clientName: z.string().trim().min(1).optional(),
  clientContactPerson: z.string().trim().optional(),
  clientEmail: z.string().trim().email('Invalid email').optional().or(z.literal('')),
  clientPhone: z.string().trim().optional().or(z.literal('')),
  clientGstin: z.string().trim().optional(),
  clientAddress: z.string().trim().optional(),
  clientCity: z.string().trim().optional(),
  clientState: z.string().trim().optional(),
  isInterState: z.boolean().optional(),
  taxPercent: z.coerce.number().min(0).max(100).optional(),
  taxAmount: z.coerce.number().min(0).optional(), // rupees from UI; converted to paise on server
  notes: z.string().trim().optional(),
  terms: z.array(z.string().trim()).optional(),
  bankDetails: z.object({
    bankName: z.string().trim().optional(),
    accountName: z.string().trim().optional(),
    accountNumber: z.string().trim().optional(),
    ifscCode: z.string().trim().optional(),
    branch: z.string().trim().optional(),
  }).optional(),
  signatureImage: z.string().optional(),
  signatoryName: z.string().trim().optional(),
  signatoryDesignation: z.string().trim().optional(),
  hideSignature: z.boolean().optional(),
  validUntil: z.coerce.date().optional(),
  sites: z.array(quotationLineSchema).min(1, 'At least one site is required'),
}).refine((q) => Boolean(q.leadId || q.partyId), {
  message: 'Select the client this quotation is for',
  path: ['leadId'],
});

export const updateQuotationSchema = createQuotationSchema.innerType().partial();

export const listQuotationsSchema = z.object({
  page: z.coerce.number().min(1).default(1),
  limit: z.coerce.number().min(1).max(500).default(25),
  search: z.string().trim().optional(),
  status: z.string().trim().optional(),
  leadId: objectId.optional(),
  createdBy: objectId.optional(),
  agentId: objectId.optional(),
  /** Sales Manager: quotations created by their team (direct reports). */
  team: z.coerce.boolean().optional(),
});

export const sendQuotationSchema = z.object({
  sentTo: z.string().trim().min(1, 'Enter a valid recipient email or contact'),
  channel: z.enum(['email', 'whatsapp', 'link']).optional().default('email'),
  message: z.string().trim().optional(),
});

export const rejectQuotationSchema = z.object({
  rejectionReason: z
    .string()
    .trim()
    .min(10, 'Rejection reason must be at least 10 characters long'),
});

export type CreateQuotationInput = z.infer<typeof createQuotationSchema>;
export type UpdateQuotationInput = z.infer<typeof updateQuotationSchema>;
export type ListQuotationsQuery = z.infer<typeof listQuotationsSchema>;
export type SendQuotationInput = z.infer<typeof sendQuotationSchema>;
export type RejectQuotationInput = z.infer<typeof rejectQuotationSchema>;
