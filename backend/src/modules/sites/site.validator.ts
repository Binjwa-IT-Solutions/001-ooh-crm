
import { z } from "zod";

const mediaTypes = [
  "Billboard",
  "Hoarding",
  "Transit",
  "Metro",
  "Airport",
  "Mall",
  "Digital",
  "Other",
] as const;

const availabilityTypes = [
  "Plan Received",
  "On Boarding",
  "Media Booking",
  "Negotiation",
  "Available",
  "Request Send",
  "Request",
  "Send",
  "Booked",
] as const;

const statusTypes = [
  "On Call",
  "On Mail",
  "WhatsApp",
  "Manual",
  "Draft",
  "Pending",
  "Approved",
  "Rejected",
] as const;

/** Duration in whole days; blank / null means "not set". */
const durationSchema = z
  .union([z.literal(""), z.null(), z.coerce.number()])
  .transform((v) => (v === "" || v === null ? null : v))
  .refine(
    (v) => v === null || (Number.isInteger(v) && v >= 1 && v <= 3650),
    "Duration must be a whole number of days (1 or more)"
  )
  .optional();

/** Optional date string; blank means "not set". */
const optionalDateString = z
  .union([z.string(), z.null()])
  .transform((v) => (v && v.trim() ? v : null))
  .optional();

/* ----------------------------------
   CREATE
----------------------------------- */

export const createSiteSchema =
  z.object({
    atrNo: z.string().optional(),

    clientName:
      z.string().min(1),

    salesPersonName:
      z.string().min(1),

    salesPersonContact:
      z.string().optional(),

    vendorContact:
      z.string().optional(),

    state:
      z.string().min(1),

    city:
      z.string().min(1),

    location:
      z.string().optional(),

    mediaType:
      z.enum(mediaTypes),

    quantity:
      z.coerce.number().min(0),

    startDate:
      optionalDateString,

    endDate:
      optionalDateString,

    duration:
      durationSchema,

    vendorName:
      z.string().min(1),

    vendorSearchRequired:
      z.boolean().optional(),

    /** Only used for Admin / General Manager; sales and ops roles get their own team. */
    atrTeam:
      z.enum(["sales", "operations"]).optional(),

    availability:
      z.string().optional(),

    status:
      z.string().optional(),
  });

/* ----------------------------------
   UPDATE
----------------------------------- */

export const updateSiteSchema =
  z
    .object({
      atrNo:
        z.string().optional(),

      clientName:
        z.string().min(1).optional(),

      salesPersonName:
        z.string().min(1).optional(),

      salesPersonContact:
        z.string().optional(),

      vendorContact:
        z.string().optional(),

      state:
        z.string().min(1).optional(),

      city:
        z.string().min(1).optional(),

      location:
        z.string().optional(),

      mediaType:
        z.enum(mediaTypes).optional(),

      quantity:
        z.coerce.number().min(0).optional(),

      startDate:
        optionalDateString,

      endDate:
        optionalDateString,

      duration:
        durationSchema,

      vendorName:
        z.string().min(1).optional(),

      vendorSearchRequired:
        z.boolean().optional(),

      availability:
        z.string().optional(),

      status:
        z.string().optional(),
    })
    .refine(
      (data) => {
        if (
          data.startDate &&
          data.endDate
        ) {
          return (
            new Date(
              data.endDate
            ) >=
            new Date(
              data.startDate
            )
          );
        }

        return true;
      },
      {
        message:
          "End date must be on or after start date",
      }
    );

/* ----------------------------------
   QUERY
----------------------------------- */

export const siteQuerySchema =
  z.object({
    search:
      z.string().optional(),

    state:
      z.string().optional(),

    city:
      z.string().optional(),

    vendorName:
      z.string().optional(),

    salesPersonName:
      z.string().optional(),

    mediaType:
      z.enum(
        mediaTypes
      ).optional(),

    availability:
      z.string().optional(),

    status:
      z.string().optional(),
  });

/* ----------------------------------
   TYPES
----------------------------------- */

export type CreateSiteInput =
  z.infer<
    typeof createSiteSchema
  >;

export type UpdateSiteInput =
  z.infer<
    typeof updateSiteSchema
  >;

export type SiteQueryInput =
  z.infer<
    typeof siteQuerySchema
  >;

