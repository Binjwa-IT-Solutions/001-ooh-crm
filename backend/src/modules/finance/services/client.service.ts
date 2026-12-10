import { Types } from "mongoose";

import { fileService } from "../../../core/files/index.js";
import { ConflictError, NotFoundError } from "../../../core/errors/index.js";
import { toObjectId } from "../../../core/db/basePlugin.js";
import type { RequestContext } from "../../../core/context.js";
import { Client } from "../models/client.model.js";
import { Lead } from "../../leads/leads.model.js";
import type { CreateClientInput } from "../validators/client.validator.js";

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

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
        .select("companyName contactPerson mobile email companyAddress city")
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
    return client.toObject();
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
      { new: true, runValidators: true },
    ).lean();
    if (!client) throw new NotFoundError("Party not found");
    return client;
  },
};
