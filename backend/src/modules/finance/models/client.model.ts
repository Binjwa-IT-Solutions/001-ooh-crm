import mongoose, { Schema, type Types } from "mongoose";

import { basePlugin, type BaseDocument } from "../../../core/db/basePlugin.js";
import { VENDOR_TYPES } from "../../vendors/vendor.model.js";
import { DOCUMENT_TYPES } from "../../vendors/vendor.validator.js";

/**
 * A billing party (client) created by Finance from the invoice form.
 * Same fields as a Vendor, so the "Create party" form mirrors "Add Vendor".
 * Invoices store its id in `partyId` (which may also hold a CRM Lead id).
 */

/** Client Type choices: the same business entity types as vendors. */
export const CLIENT_TYPES = VENDOR_TYPES;
export type ClientType = (typeof CLIENT_TYPES)[number];
export type ClientStatus = "Active" | "Inactive" | "Blacklist";

export interface IClient extends BaseDocument {
  name: string;
  clientType: ClientType;
  registrationStatus: "Registered" | "Unregistered" | "Pending";
  gstNumber?: string;
  panNumber?: string;
  msmeRegistered: boolean;
  msmeNumber?: string;
  udyamRegistration?: string;
  bankDetails: {
    accountHolder?: string;
    bankName?: string;
    accountNumber?: string;
    ifsc?: string;
    branch?: string;
  };
  paymentTerms?: string;
  state?: string;
  citiesServed: string[];
  /** The client's permanent / registered (GST) address. */
  permanentAddress?: string;
  /** True: invoices bill to the permanent address. False: to `billingAddress`. */
  billingSameAsPermanent: boolean;
  billingAddress?: string;
  primaryContact: { name: string; email?: string; phone?: string };
  documents: { _id?: Types.ObjectId; type: string; name: string; url?: string; fileKey?: string }[];
  status: ClientStatus;
}

const contactSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, trim: true, lowercase: true },
    phone: { type: String, trim: true },
  },
  { _id: false },
);

const bankSchema = new Schema(
  {
    accountHolder: String,
    bankName: String,
    accountNumber: String,
    ifsc: { type: String, uppercase: true },
    branch: String,
  },
  { _id: false },
);

const documentSchema = new Schema({
  type: { type: String, enum: [...DOCUMENT_TYPES], required: true },
  name: { type: String, required: true },
  url: String,
  fileKey: String,
});

const clientSchema = new Schema<IClient>({
  name: { type: String, required: true, trim: true, index: true },
  clientType: { type: String, enum: [...CLIENT_TYPES], required: true },
  registrationStatus: {
    type: String,
    enum: ["Registered", "Unregistered", "Pending"],
    default: "Pending",
  },
  gstNumber: { type: String, uppercase: true, trim: true },
  panNumber: { type: String, uppercase: true, trim: true },
  msmeRegistered: { type: Boolean, default: false },
  msmeNumber: { type: String, uppercase: true, trim: true },
  udyamRegistration: { type: String, uppercase: true, trim: true },
  bankDetails: { type: bankSchema, default: {} },
  paymentTerms: { type: String, trim: true },
  state: { type: String, trim: true },
  citiesServed: { type: [String], default: [] },
  permanentAddress: { type: String, trim: true, default: '' },
  billingSameAsPermanent: { type: Boolean, default: true },
  billingAddress: { type: String, trim: true, default: '' },
  primaryContact: { type: contactSchema, required: true },
  documents: { type: [documentSchema], default: [] },
  status: {
    type: String,
    enum: ["Active", "Inactive", "Blacklist"],
    default: "Active",
    index: true,
  },
});

clientSchema.plugin(basePlugin);

export const Client = mongoose.model<IClient>("Client", clientSchema);
