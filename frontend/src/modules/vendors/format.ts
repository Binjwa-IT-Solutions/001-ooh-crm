import { VENDOR_TYPES, type Vendor, type VendorFormData } from "./types";

/** The preset choices; anything else is custom terms typed under "Manual". */
const STANDARD_PAYMENT_TERMS: string[] = ["Net 30", "Net 45"];

export function getEmptyVendorForm(): VendorFormData {
  return {
    name: "",
    vendorType: "",
    registrationStatus: "Pending",

    gstNumber: "",
    panNumber: "",

    msmeRegistered: false,
    msmeNumber: "",
    udyamRegistration: "",

    city: "",
    state: "",
    citiesServed: [],

    primaryContact: {
      name: "",
      email: "",
      phone: "",
    },

    secondaryContacts: [],

    paymentTerms: "Net 30",
    manualPaymentTerms: "",

    bankDetails: {
      accountHolder: "",
      bankName: "",
      accountNumber: "",
      ifsc: "",
      branch: "",
    },

    vendorRating: undefined,

    documents: [],

    status: "Active",
  };
}

export function vendorToForm(vendor: Vendor): VendorFormData {
  return {
    name: vendor.name || "",
    // An earlier type (Company, MSME, …) isn't in the new list — pick again when editing
    vendorType: (VENDOR_TYPES as readonly string[]).includes(vendor.vendorType)
      ? (vendor.vendorType as VendorFormData["vendorType"])
      : "",
    registrationStatus: vendor.registrationStatus || "Pending",

    gstNumber: vendor.gstNumber || "",
    panNumber: vendor.panNumber || "",

    msmeRegistered: vendor.msmeRegistered || false,
    msmeNumber: vendor.msmeNumber || "",
    udyamRegistration: vendor.udyamRegistration || "",

    city: vendor.city || vendor.citiesServed?.[0] || "",
    state: vendor.state || "",
    citiesServed: vendor.citiesServed || [],

    primaryContact: vendor.primaryContact || {
      name: "",
      email: "",
      phone: "",
    },

    secondaryContacts: vendor.secondaryContacts || [],

    // Custom terms are stored as their text; show them as "Manual" + the text.
    ...(vendor.paymentTerms && !STANDARD_PAYMENT_TERMS.includes(vendor.paymentTerms)
      ? { paymentTerms: "Manual" as const, manualPaymentTerms: vendor.paymentTerms }
      : {
          paymentTerms: (vendor.paymentTerms as VendorFormData["paymentTerms"]) || "Net 30",
          manualPaymentTerms: vendor.manualPaymentTerms || "",
        }),

    bankDetails: vendor.bankDetails || {
      accountHolder: "",
      bankName: "",
      accountNumber: "",
      ifsc: "",
      branch: "",
    },

    vendorRating: vendor.vendorRating,

    documents: vendor.documents || [],

    status: vendor.status || "Active",
  };
}

export function formatValue(value?: string) {
  return value?.trim() || "—";
}

export function formatGST(value?: string) {
  return value?.trim().toUpperCase() || "—";
}

export function formatPAN(value?: string) {
  return value?.trim().toUpperCase() || "—";
}

export function formatMSME(value?: string) {
  return value?.trim().toUpperCase() || "—";
}