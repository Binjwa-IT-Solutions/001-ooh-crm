import { z } from "zod";

/** Form fields arrive as strings; an empty / missing one means "no value", never 0. */
const optionalNumber = (schema: z.ZodNumber) =>
  z.preprocess(
    (v) => (v === undefined || v === null || v === "" ? undefined : Number(v)),
    schema.optional(),
  );

export const createProofSchema =
  z.object({
    // No GPS (e.g. an office upload) is saved as no location — never a made-up one.
    lat: optionalNumber(z.number().min(-90).max(90)),

    lng: optionalNumber(z.number().min(-180).max(180)),

    gpsAccuracy: optionalNumber(z.number().positive()),

    capturedAt: z
      .string()
      .optional()
      .default(() => new Date().toISOString()),

    deviceInfo:
      z.string().optional(),

    locationName:
      z.string().optional(),

    campaignId:
      z.string().optional(),

    vendorId:
      z.string().optional(),
  });

export const generateProofLinkSchema =
  z.object({
    campaignId:
      z.string().optional(),

    vendorId:
      z.string().optional(),
  });

export const proofQuerySchema =
  z.object({
    taskId:
      z.string().optional(),

    campaignId:
      z.string().optional(),

    vendorId:
      z.string().optional(),

    atrId:
      z.string().optional(),

    status:
      z.enum([
        "Pending",
        "Approved",
        "Complete",
        "Rejected",
      ]).optional(),

    uploadedBy:
      z.string().optional(),
  });

export const reviewProofSchema =
  z
    .object({
      status: z.enum([
        "Approved",
        "Complete",
        "Rejected",
      ]),

      rejectionReason:
        z.string().optional(),
    })
    .superRefine(
      (data, ctx) => {
        if (
          data.status ===
            "Rejected" &&
          (!data.rejectionReason ||
            data.rejectionReason.trim()
              .length < 10)
        ) {
          ctx.addIssue({
            code: "custom",
            path: [
              "rejectionReason",
            ],
            message:
              "Rejection reason must be at least 10 characters",
          });
        }
      }
    );