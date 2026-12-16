import { z } from "zod";
import { CampaignStatus } from "./campaign.model.js";

const objectId = z
  .string()
  .regex(/^[0-9a-fA-F]{24}$/, "Invalid ObjectId");

/** One site card from the campaign form's "Add Site" popup (same shape as on invoices). */
const siteItemSchema = z.object({
  description: z.string().trim().min(1, "Site name is required").max(300),
  siteDescription: z.string().max(2000).optional(),
  hsn: z.string().trim().max(20).optional(),
  sizeHeight: z.string().trim().max(20).optional(),
  sizeLength: z.string().trim().max(20).optional(),
  rate: z.string().trim().max(20).refine((r) => Number(r) > 0, "Site rate must be above 0"),
  quantity: z.string().trim().max(10).optional(),
  days: z.string().trim().max(10).optional(),
  hasCustomDates: z.boolean().optional(),
  startDate: z.string().trim().max(10).optional(),
  endDate: z.string().trim().max(10).optional(),
  discountPercent: z.number().min(0).max(100).optional(),
  taxPercent: z.number().min(0).max(100).optional(),
  taxType: z.enum(["GST", "IGST"]).optional(),
});

const campaignBaseSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Campaign name is required")
    .max(200),

  // Either an existing lead, or a manually typed client name (null leadId clears the link).
  leadId: objectId.nullable().optional(),
  clientName: z.string().trim().max(200).optional(),

  quotationId: objectId.optional(),
  quotationNo: z.string().trim().optional(),
  quotationName: z.string().trim().optional(),
  piNo: z.string().trim().optional(),
  state: z.string().trim().optional(),

  city: z
    .string()
    .trim()
    .min(1, "City is required")
    .max(100),

  startDate: z.coerce.date(),

  endDate: z.coerce.date(),

  // Sites are optional: when a quotation is linked, its sites are used.
  siteIds: z
    .array(objectId)
    .optional()
    .default([]),

  // Optional, in paise; a campaign saved without it gets 0.
  contractedValue: z
    .number()
    .int()
    .nonnegative()
    .optional(),

  // Media type: ATL (above the line) or BTL (below the line). Optional.
  mediaType: z.enum(["ATL", "BTL"]).optional(),

  // Optional site cards (Add Site popup); an invoice linked to the campaign can load them.
  siteItems: z.array(siteItemSchema).max(200).optional(),

  status: z.nativeEnum(CampaignStatus).optional(),

  assignedManager: objectId.optional(),
});

export const createCampaignSchema = campaignBaseSchema.refine(
  (data) => Boolean(data.leadId) || Boolean(data.clientName?.trim()),
  { message: "Client is required", path: ["leadId"] },
);

export const updateCampaignStatusSchema = z.object({
  status: z.nativeEnum(CampaignStatus),
  reason: z.string().trim().max(500).optional(),
});

export const campaignListQuerySchema = z.object({
  search: z.string().trim().optional(),
  leadId: objectId.optional(),

  status: z.nativeEnum(CampaignStatus).optional(),

  state: z
    .string()
    .trim()
    .optional(),

  city: z
    .string()
    .trim()
    .optional(),

  manager: z.string().trim().optional(),

  startDate: z.coerce.date().optional(),

  endDate: z.coerce.date().optional(),

  myCampaigns: z
    .preprocess((val) => {
      if (typeof val === "string") return val.toLowerCase() === "true";
      return Boolean(val);
    }, z.boolean())
    .optional(),

  agentId: objectId.optional(),

  tab: z
    .enum(["all", "live", "closed", "renewals"])
    .optional(),

  page: z.coerce
    .number()
    .int()
    .positive()
    .default(1),

  limit: z.coerce
    .number()
    .int()
    .positive()
    .max(100)
    .default(20),
});

export const updateCampaignSchema = campaignBaseSchema.partial();