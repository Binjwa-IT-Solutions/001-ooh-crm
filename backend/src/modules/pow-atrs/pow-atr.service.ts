import mongoose from "mongoose";

import { ForbiddenError, NotFoundError } from "../../core/errors/index.js";
import { visibleCreatorIds, type AtrViewer } from "../sites/site.service.js";
import { PowAtr } from "./pow-atr.model.js";
import type { PowAtrInput, PowAtrQuery } from "./pow-atr.validator.js";

/** Who sees which POW ATR: same as Operation ATRs (own / own + direct reports / all). */
async function scopeFor(viewer: AtrViewer): Promise<Record<string, unknown>> {
  const ids = await visibleCreatorIds(viewer);
  if (ids === null) return {};
  return {
    createdBy: {
      $in: ids
        .filter((id) => mongoose.Types.ObjectId.isValid(id))
        .map((id) => new mongoose.Types.ObjectId(id)),
    },
  };
}

const escapeRegex = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** India-time day bounds for a YYYY-MM-DD date. */
const dayStart = (ymd: string) => new Date(`${ymd}T00:00:00.000+05:30`);
const dayEnd = (ymd: string) => new Date(`${ymd}T23:59:59.999+05:30`);

async function nextPowNo(): Promise<string> {
  const last = await PowAtr.findOne({ powNo: /^POW-\d+$/ })
    .sort({ createdAt: -1 })
    .select("powNo")
    .lean();
  const n = last ? Number(last.powNo.replace("POW-", "")) || 0 : 0;
  return `POW-${String(n + 1).padStart(4, "0")}`;
}

const clean = (input: PowAtrInput) => ({
  clientName: input.clientName ?? "",
  state: input.state ?? "",
  city: input.city ?? "",
  salesPersonName: input.salesPersonName ?? "",
  remarks: input.remarks ?? "",
});

export async function createPowAtr(input: PowAtrInput, viewer: AtrViewer) {
  // Retry once on a number clash (two saves at the same moment).
  for (let attempt = 0; ; attempt++) {
    try {
      return await PowAtr.create({
        ...clean(input),
        powNo: await nextPowNo(),
        createdBy: mongoose.Types.ObjectId.isValid(viewer.id) ? new mongoose.Types.ObjectId(viewer.id) : null,
        createdByName: viewer.name,
        createdByRole: viewer.role,
      });
    } catch (error) {
      if (attempt < 2 && (error as { code?: number })?.code === 11000) continue;
      throw error;
    }
  }
}

export async function listPowAtrs(query: PowAtrQuery, viewer: AtrViewer) {
  const and: Record<string, unknown>[] = [{ deletedAt: null }];
  const scope = await scopeFor(viewer);
  if (Object.keys(scope).length) and.push(scope);
  if (query.creatorId) and.push({ createdBy: new mongoose.Types.ObjectId(query.creatorId) });
  if (query.from || query.to) {
    and.push({
      createdAt: {
        ...(query.from ? { $gte: dayStart(query.from) } : {}),
        ...(query.to ? { $lte: dayEnd(query.to) } : {}),
      },
    });
  }
  if (query.search) {
    const re = { $regex: escapeRegex(query.search), $options: "i" };
    and.push({
      $or: [
        { powNo: re },
        { clientName: re },
        { city: re },
        { state: re },
        { salesPersonName: re },
        { remarks: re },
        { createdByName: re },
      ],
    });
  }
  return PowAtr.find({ $and: and }).sort({ createdAt: -1 }).limit(1000).lean();
}

/** The person who filled it, or Admin / GM, may edit a POW ATR. */
export async function updatePowAtr(id: string, input: PowAtrInput, viewer: AtrViewer) {
  if (!mongoose.Types.ObjectId.isValid(id)) throw new NotFoundError("POW ATR not found");
  const doc = await PowAtr.findOne({ _id: id, deletedAt: null });
  if (!doc) throw new NotFoundError("POW ATR not found");
  const isOwner = doc.createdBy && String(doc.createdBy) === viewer.id;
  if (!isOwner && !["admin", "manager"].includes(viewer.role)) {
    throw new ForbiddenError("Only the person who filled this POW ATR can edit it.");
  }
  for (const [key, value] of Object.entries(input)) {
    if (value !== undefined) doc.set(key, value);
  }
  await doc.save();
  return doc;
}
