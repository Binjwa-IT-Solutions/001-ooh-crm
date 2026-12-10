import { VENDOR_TYPES } from "./vendor.model.js";
import { z } from "zod";

/**
 * Vendor validation. Every message says what is wrong AND what a correct value
 * looks like — the form shows them next to the field.
 */

/** GSTIN: 2-digit state code + 10-char PAN + entity no. + "Z" + checksum, e.g. 23ABCDE1234F1Z5. */
const gstRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
/** PAN: 5 letters, 4 digits, 1 letter, e.g. ABCDE1234F. */
const panRegex = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
/** Udyam Registration Number, e.g. UDYAM-MP-23-0012345. */
const udyamRegex = /^UDYAM-[A-Z]{2}-[0-9]{2}-[0-9]{7}$/;

export const DOCUMENT_TYPES = [
  "GST Certificate",
  "Bank Proof",
  "Business License",
  "MSME Certificate",
  "PAN",
  "UDYAM Registration",
  "Company Documentation",
  "Other",
] as const;

/** Optional text: trimmed, "" allowed. */
const optionalText = (max = 200) => z.string().trim().max(max, `Keep this under ${max} characters`).optional();

/** Optional code checked against a pattern when filled in; stored upper-case without spaces. */
const optionalCode = (regex: RegExp, message: string) =>
  z
    .string()
    .trim()
    .transform((v) => v.toUpperCase().replace(/\s+/g, ""))
    .refine((v) => !v || regex.test(v), message)
    .optional();

const phoneSchema = z
  .string()
  .trim()
  .refine((v) => {
    if (!v) return true;
    const digits = v.replace(/[\s\-()]/g, "").replace(/^\+?91(?=\d{10}$)/, "").replace(/^0(?=\d{10}$)/, "");
    return /^[0-9]{10}$/.test(digits);
  }, "Enter a 10-digit mobile number, e.g. 9876543210 (+91 is optional)")
  .optional();

const contactSchema = z.object({
  name: z.string().trim().min(1, "Person name is required").max(120, "Name is too long"),
  email: z.string().trim().toLowerCase().email("Enter a valid email, e.g. name@company.com").optional().or(z.literal("")),
  phone: phoneSchema,
});

const bankSchema = z.object({
  accountHolder: optionalText(120),
  bankName: optionalText(120),
  accountNumber: z
    .string()
    .trim()
    .refine((v) => !v || /^[0-9]{9,18}$/.test(v), "Account number must be 9–18 digits, numbers only")
    .optional(),
  // No fixed format: bank codes vary in length. Stored upper-case without spaces.
  ifsc: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase().replace(/\s+/g, ""))
    .refine((v) => v.length <= 30, "IFSC is too long — keep it under 30 characters")
    .optional(),
  branch: optionalText(120),
});

const documentSchema = z.object({
  type: z.enum(DOCUMENT_TYPES),
  name: z.string().min(1),
  url: z.string().optional(),
  fileKey: z.string().optional(),
});

/** Shared with finance "parties" (clients), which use the same fields. */
export const vendorShape = z.object({
  name: z.string().trim().min(1, "Vendor name is required").max(150, "Vendor name is too long"),

  vendorType: z.enum(VENDOR_TYPES, {
    errorMap: () => ({ message: "Pick a vendor type" }),
  }),

  registrationStatus: z.enum(["Registered", "Unregistered", "Pending"]).default("Pending"),

  gstNumber: optionalCode(
    gstRegex,
    "GST number must be 15 characters like 23ABCDE1234F1Z5 — 2-digit state code, the 10-character PAN, then 3 more characters",
  ),

  panNumber: optionalCode(panRegex, "PAN must be 10 characters like ABCDE1234F (5 letters, 4 digits, 1 letter)"),

  msmeRegistered: z.boolean().default(false),

  msmeNumber: optionalText(40),

  udyamRegistration: optionalCode(udyamRegex, "Udyam number must look like UDYAM-MP-23-0012345"),

  bankDetails: bankSchema.default({}),

  /** "Net 30", "Net 45", or the custom terms typed in. */
  paymentTerms: optionalText(200),

  state: z.string().trim().min(1, "Select the vendor's state").max(80),

  citiesServed: z
    .union([z.array(z.string()), z.string().transform((str) => str.split(","))])
    .transform((val) =>
      Array.from(
        new Set(
          (Array.isArray(val) ? val : [val])
            .map((city) => (typeof city === "string" ? city.trim() : ""))
            .filter(Boolean),
        ),
      ),
    )
    .default([]),

  primaryContact: contactSchema,

  secondaryContacts: z.array(contactSchema).default([]),

  vendorRating: z.number().min(1).max(5).optional(),

  documents: z.array(documentSchema).default([]),

  status: z.enum(["Active", "Inactive", "Blacklist"]).default("Active"),
});

type VendorShape = Partial<z.infer<typeof vendorShape>>;

/** Rules that compare two fields. */
export function crossCheck(data: VendorShape, ctx: z.RefinementCtx) {
  // The PAN is embedded in the GSTIN (characters 3–12); they must agree.
  if (
    data.gstNumber &&
    data.panNumber &&
    gstRegex.test(data.gstNumber) &&
    panRegex.test(data.panNumber) &&
    data.gstNumber.slice(2, 12) !== data.panNumber
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["gstNumber"],
      message: `GST number does not match the PAN — characters 3 to 12 of the GSTIN should be ${data.panNumber}`,
    });
  }
  if (data.msmeRegistered && !data.msmeNumber?.trim() && !data.udyamRegistration) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["udyamRegistration"],
      message: "MSME Registered is ticked — enter the Udyam (or MSME) number, or untick it",
    });
  }
}

export const createVendorSchema = vendorShape.superRefine(crossCheck);

export const updateVendorSchema = vendorShape
  .partial()
  .superRefine(crossCheck)
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field is required",
  });

export type CreateVendorInput = z.infer<typeof createVendorSchema>;

export type UpdateVendorInput = z.infer<typeof updateVendorSchema>;
