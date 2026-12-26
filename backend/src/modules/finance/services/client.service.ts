import { Types } from "mongoose";

import { fileService } from "../../../core/files/index.js";
import { ConflictError, NotFoundError } from "../../../core/errors/index.js";
import { toObjectId } from "../../../core/db/basePlugin.js";
import type { RequestContext } from "../../../core/context.js";
import { Client, type IClient } from "../models/client.model.js";
import { Lead } from "../../leads/leads.model.js";
import type { CreateClientInput } from "../validators/client.validator.js";

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

type PartyDoc = Pick<
  IClient,
  | "name"
  | "clientType"
  | "registrationStatus"
  | "gstNumber"
  | "panNumber"
  | "msmeRegistered"
  | "msmeNumber"
  | "udyamRegistration"
  | "bankDetails"
  | "paymentTerms"
  | "state"
  | "citiesServed"
  | "permanentAddress"
  | "primaryContact"
> & { _id: Types.ObjectId; createdBy?: Types.ObjectId | null; createdAt?: Date };

/**
 * A party Finance creates on the invoice form also appears in Leads → All Leads
 * (Admin / GM): as a Won lead, source "Finance", linked by partyId. It is never
 * in the Unclaimed pool (status Won) and sales users don't see it (nobody of theirs
 * owns it). Idempotent: does nothing if the party already has its lead.
 */
export async function ensureLeadForParty(party: PartyDoc): Promise<void> {
  if (await Lead.exists({ partyId: party._id })) return;
  const at = party.createdAt ?? new Date();
  await Lead.create({
    partyId: party._id,
    companyName: party.name,
    contactPerson: party.primaryContact?.name || party.name,
    // A lead needs a mobile; a party's phone is optional.
    mobile: party.primaryContact?.phone || "Not provided",
    email: party.primaryContact?.email || undefined,
    companyAddress: party.permanentAddress || undefined,
    city: party.citiesServed?.[0] || "",
    state: party.state || undefined,
    clientType: party.clientType,
    registrationStatus: party.registrationStatus,
    gstNumber: party.gstNumber || undefined,
    panNumber: party.panNumber || undefined,
    msmeRegistered: Boolean(party.msmeRegistered),
    msmeNumber: party.msmeNumber || undefined,
    udyamRegistration: party.udyamRegistration || undefined,
    paymentTerms: party.paymentTerms || undefined,
    bankDetails: party.bankDetails,
    source: "Finance",
    status: "Won",
    receivedAt: at,
    statusHistory: [
      {
        to: "Won",
        changedBy: party.createdBy ?? null,
        reason: "Party created by Finance on the invoice form",
        changedAt: at,
      },
    ],
    createdBy: party.createdBy ?? null,
    updatedBy: party.createdBy ?? null,
  });
}

export const clientService = {
  /** Parties for the invoice "Select Existing Client" list (newest first). */
  async list(search?: string) {
    const query: Record<string, unknown> = { deletedAt: null, status: { $ne: "Blacklist" } };
    if (search?.trim()) {
      const rx = { $regex: escapeRegex(search.trim()), $options: "i" };
      query.$or = [{ name: rx }, { gstNumber: rx }, { "primaryContact.name": rx }];
    }
    return Client.find(query).sort({ createdAt: -1 }).limit(500).lean();
  },

  /**
   * Options for the invoice "Select Existing Client / Lead" search box: saved
   * parties plus CRM leads. Finance has no lead access, so only the fields an
   * invoice needs are returned (name, contact, address, city) — never notes,
   * history or assignment.
   */
  async pickerOptions(search?: string, limit = 30) {
    const term = search?.trim();
    const rx = term ? { $regex: escapeRegex(term), $options: "i" } : null;

    const partyQuery: Record<string, unknown> = { deletedAt: null, status: { $ne: "Blacklist" } };
    if (rx) partyQuery.$or = [{ name: rx }, { gstNumber: rx }, { "primaryContact.name": rx }, { state: rx }];

    const leadQuery: Record<string, unknown> = { deletedAt: null };
    if (rx) leadQuery.$or = [{ companyName: rx }, { contactPerson: rx }, { city: rx }, { mobile: rx }, { email: rx }];

    const [parties, leads] = await Promise.all([
      Client.find(partyQuery).sort({ createdAt: -1 }).limit(limit).lean(),
      Lead.find(leadQuery)
        .select("companyName contactPerson mobile email companyAddress city state gstNumber panNumber clientType paymentTerms")
        .sort({ updatedAt: -1 })
        .limit(limit)
        .lean(),
    ]);

    return {
      parties,
      leads: leads.map((l) => ({
        id: String(l._id),
        companyName: l.companyName,
        contactPerson: l.contactPerson,
        mobile: l.mobile,
        email: l.email,
        companyAddress: l.companyAddress,
        city: l.city,
        state: l.state,
        gstNumber: l.gstNumber,
        panNumber: l.panNumber,
        clientType: l.clientType,
        // Sets the invoice's due date (invoice date + the terms' days).
        paymentTerms: l.paymentTerms,
      })),
    };
  },

  async create(input: CreateClientInput, ctx: RequestContext) {
    // Same GSTIN twice is almost always a duplicate party.
    if (input.gstNumber) {
      const existing = await Client.findOne({ gstNumber: input.gstNumber, deletedAt: null }).lean();
      if (existing) {
        throw new ConflictError(`A party with GST number ${input.gstNumber} already exists: "${existing.name}"`);
      }
    }
    const actor = toObjectId(ctx.user.id);
    const client = await Client.create({ ...input, createdBy: actor, updatedBy: actor });
    const saved = client.toObject();
    // Also list it in Leads → All Leads. A failure here must not fail the invoice flow.
    try {
      await ensureLeadForParty(saved as unknown as PartyDoc);
    } catch (err) {
      console.error("[parties] could not create the lead for party", String(client._id), err);
    }
    return saved;
  },

  /**
   * Parties saved before parties were mirrored as leads: create their leads.
   * Cheap when there is nothing to do (one distinct + one find).
   */
  async ensurePartyLeads(): Promise<number> {
    const linked = (await Lead.distinct("partyId", { partyId: { $ne: null } })) as Types.ObjectId[];
    const missing = await Client.find({ deletedAt: null, _id: { $nin: linked } }).lean();
    let created = 0;
    for (const party of missing) {
      try {
        await ensureLeadForParty(party as unknown as PartyDoc);
        created += 1;
      } catch (err) {
        console.error("[parties] could not create the lead for party", String(party._id), err);
      }
    }
    return created;
  },

  async addDocuments(id: string, uploads: { file: Express.Multer.File; type: string }[]) {
    if (!Types.ObjectId.isValid(id) || !(await Client.exists({ _id: id, deletedAt: null }))) {
      throw new NotFoundError("Party not found");
    }
    const documents = [];
    for (const { file, type } of uploads) {
      const stored = await fileService.save(file, { folder: "clients" });
      documents.push({ type, name: file.originalname, url: stored.url, fileKey: stored.key });
    }
    const client = await Client.findByIdAndUpdate(
      id,
      { $push: { documents: { $each: documents } } },
      { returnDocument: 'after', runValidators: true },
    ).lean();
    if (!client) throw new NotFoundError("Party not found");
    return client;
  },
};
