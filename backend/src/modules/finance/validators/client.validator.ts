import { z } from "zod";

import { CLIENT_TYPES } from "../models/client.model.js";
import { crossCheck, vendorShape } from "../../vendors/vendor.validator.js";

/**
 * "Create party" uses the same rules as "Add Vendor" (GST/PAN/Udyam formats,
 * bank details, contact) — only the wording and the type field differ — plus
 * the client's addresses.
 */
export const createClientSchema = vendorShape
  .omit({ vendorType: true, name: true, state: true, secondaryContacts: true, vendorRating: true, documents: true })
  .extend({
    name: z.string().trim().min(1, "Client name is required").max(150, "Client name is too long"),
    clientType: z.enum(CLIENT_TYPES, { errorMap: () => ({ message: "Pick a client type" }) }),
    state: z.string().trim().min(1, "Select the client's state").max(80),
    permanentAddress: z
      .string()
      .trim()
      .min(1, "Enter the client's permanent address (as on their GST registration)")
      .max(500, "Keep the address under 500 characters"),
    billingSameAsPermanent: z.boolean().default(true),
    billingAddress: z.string().trim().max(500, "Keep the address under 500 characters").optional().default(""),
  })
  .superRefine((data, ctx) => {
    crossCheck(data, ctx);
    if (!data.billingSameAsPermanent && !data.billingAddress) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["billingAddress"],
        message: 'Enter the billing address, or tick "Same as GST address"',
      });
    }
  })
  // One source of truth: when billing = GST address, store that address as the billing address too.
  .transform((data) => ({
    ...data,
    billingAddress: data.billingSameAsPermanent ? data.permanentAddress : data.billingAddress,
  }));

export type CreateClientInput = z.infer<typeof createClientSchema>;
