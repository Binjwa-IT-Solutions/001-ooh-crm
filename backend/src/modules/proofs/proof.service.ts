import crypto from "crypto";
import mongoose from "mongoose";

import "../campaigns/campaign.model.js";
import "../vendors/vendor.model.js";

import { fileService } from "../../core/files/index.js";
import { Proof, CampaignPow } from "./proof.model.js";

import {
  createProofSchema,
  generateProofLinkSchema,
  proofQuerySchema,
  reviewProofSchema,
} from "./proof.validator.js";

// =====================================================
// Generate Proof Link
// =====================================================

export async function generateProofLink(data?: unknown) {
  const input = data ? generateProofLinkSchema.parse(data) : {};
  const token =
    crypto.randomBytes(32).toString("hex");

  const campaignId =
    input.campaignId && mongoose.Types.ObjectId.isValid(input.campaignId)
      ? new mongoose.Types.ObjectId(input.campaignId)
      : undefined;

  const vendorId =
    input.vendorId && mongoose.Types.ObjectId.isValid(input.vendorId)
      ? new mongoose.Types.ObjectId(input.vendorId)
      : undefined;

  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

  await Proof.create({
    proofLinkToken: token,
    proofLinkUses: 0,
    proofLinkMaxUses: 999999,
    proofLinkActive: true,
    proofLinkExpiresAt: expiresAt,
    campaignId,
    vendorId,
  });

  return {
    token,
    link: `/proof/${token}`,
    expiresAt,
    message: "Proof link generated successfully (Valid for 24 hours)",
  };
}

// =====================================================
// Validate Proof Link Token
// =====================================================

export async function validateProofLinkToken(token: string) {
  if (!token) {
    return {
      valid: false,
      message: "Proof token is required",
    };
  }

  const proof = await Proof.findOne({
    proofLinkToken: token,
  })
    .populate("campaignId", "name campaignCode")
    .populate("vendorId", "name primaryContact")
    .lean();

  if (!proof) {
    return {
      valid: false,
      message: "Invalid proof link",
    };
  }

  const uses = proof.proofLinkUses ?? 0;

  if (!proof.proofLinkActive) {
    return {
      valid: false,
      message: "This proof link is inactive.",
      uses,
    };
  }

  if (proof.proofLinkExpiresAt && new Date() > new Date(proof.proofLinkExpiresAt)) {
    return {
      valid: false,
      message: "This proof link has expired (24 hours limit exceeded).",
      uses,
    };
  }

  return {
    valid: true,
    message: "Proof link is valid",
    uses,
    expiresAt: proof.proofLinkExpiresAt,
    campaign: proof.campaignId,
    vendor: proof.vendorId,
  };
}

/** GPS is saved only when the upload really had a location; otherwise the proof has none. */
function gpsFields(input: { lat?: number; lng?: number; gpsAccuracy?: number }) {
  if (typeof input.lat !== "number" || typeof input.lng !== "number") return {};
  return {
    gps: { lat: input.lat, lng: input.lng },
    ...(typeof input.gpsAccuracy === "number" ? { gpsAccuracy: input.gpsAccuracy } : {}),
  };
}

// =====================================================
// Create Proof - Authenticated Flow
// =====================================================

export async function createProof(
  data: unknown,
  file: Express.Multer.File,
  userId?: string
) {
  if (!file) {
    throw new Error("Proof image is required");
  }

  const input =
    createProofSchema.parse(data);

  // Save the image buffer to disk/storage
  const stored = await fileService.save(file, { folder: "proofs" });

  const campaignId =
    input.campaignId && mongoose.Types.ObjectId.isValid(input.campaignId)
      ? new mongoose.Types.ObjectId(input.campaignId)
      : undefined;

  const vendorId =
    input.vendorId && mongoose.Types.ObjectId.isValid(input.vendorId)
      ? new mongoose.Types.ObjectId(input.vendorId)
      : undefined;

  const uploadedBy =
    userId && mongoose.Types.ObjectId.isValid(userId)
      ? new mongoose.Types.ObjectId(userId)
      : undefined;

  const created = await Proof.create({
    originalImageKey: stored.key,
    locationName: input.locationName,
    campaignId,
    vendorId,

    ...gpsFields(input),

    capturedAt:
      new Date(input.capturedAt),

    uploadedBy,

    deviceInfo:
      input.deviceInfo || "Manual Upload",

    status: "Pending",
  });

  if (campaignId) {
    try {
      await syncCampaignPow(String(campaignId), userId);
    } catch {
      // ignore
    }
  }

  const populated = await Proof.findById(created._id)
    .populate("campaignId", "name campaignCode")
    .populate("vendorId", "name primaryContact companyName")
    .lean();

  return populated || created;
}

// =====================================================
// Create Proof Using Generated Link
// =====================================================

export async function createProofByToken(
  token: string,
  data: unknown,
  file: Express.Multer.File
) {
  if (!token) {
    throw new Error(
      "Proof token is required"
    );
  }

  if (!file) {
    throw new Error(
      "Proof image is required"
    );
  }

  const input =
    createProofSchema.parse(data);

  /*
   * Atomically increase link usage.
   * Allows unlimited photos as requested.
   */
  const link = await Proof.findOne({
    proofLinkToken: token,
    proofLinkActive: true,
  });

  if (!link) {
    throw new Error(
      "Proof link is invalid or inactive"
    );
  }

  if (link.proofLinkExpiresAt && new Date() > new Date(link.proofLinkExpiresAt)) {
    throw new Error(
      "This proof link has expired (24 hours limit exceeded)"
    );
  }

  // Atomically increase link usage
  link.proofLinkUses = (link.proofLinkUses ?? 0) + 1;
  await link.save();

  // Save the image buffer to disk/storage
  const stored = await fileService.save(file, { folder: "proofs" });

  const proof =
    await Proof.create({
      originalImageKey: stored.key,
      locationName: input.locationName,
      campaignId: link.campaignId,
      vendorId: link.vendorId,

      ...gpsFields(input),

      capturedAt:
        new Date(input.capturedAt),

      deviceInfo:
        input.deviceInfo || "Unknown",

      status: "Pending",
    });

  if (link.campaignId) {
    try {
      await syncCampaignPow(String(link.campaignId));
    } catch {
      // ignore
    }
  }

  return proof;
}

// =====================================================
// Get Proofs
// =====================================================

export async function getProofs(
  query: unknown
) {
  const filters =
    proofQuerySchema.parse(query);

  const mongoQuery: Record<
    string,
    unknown
  > = { deletedAt: null };

  if (filters.taskId && mongoose.Types.ObjectId.isValid(filters.taskId)) {
    mongoQuery.taskId =
      new mongoose.Types.ObjectId(filters.taskId);
  }

  if (filters.campaignId && mongoose.Types.ObjectId.isValid(filters.campaignId)) {
    mongoQuery.campaignId =
      new mongoose.Types.ObjectId(filters.campaignId);
  }

  if (filters.vendorId && mongoose.Types.ObjectId.isValid(filters.vendorId)) {
    mongoQuery.vendorId =
      new mongoose.Types.ObjectId(filters.vendorId);
  }

  if (filters.atrId && mongoose.Types.ObjectId.isValid(filters.atrId)) {
    mongoQuery.atrId =
      new mongoose.Types.ObjectId(filters.atrId);
  }

  if (filters.status) {
    mongoQuery.status =
      filters.status;
  }

  if (filters.uploadedBy) {
    mongoQuery.uploadedBy =
      filters.uploadedBy;
  }

  return Proof.find(mongoQuery)
    .populate("campaignId", "name campaignCode")
    .populate("vendorId", "name primaryContact")
    .sort({
      createdAt: -1,
    })
    .lean();
}

// =====================================================
// Get Proofs By Task
// =====================================================

export async function getTaskProofs(
  taskId: string
) {
  if (
    !mongoose.Types.ObjectId.isValid(
      taskId
    )
  ) {
    throw new Error(
      "Invalid task ID"
    );
  }

  return Proof.find({
    taskId,
    deletedAt: null,
  })
    .populate("campaignId", "name campaignCode")
    .populate("vendorId", "name primaryContact")
    .sort({
      createdAt: -1,
    })
    .lean();
}

// =====================================================
// Review Proof
// =====================================================

export async function reviewProof(
  proofId: string,
  data: unknown,
  reviewerId?: string
) {
  if (
    !mongoose.Types.ObjectId.isValid(
      proofId
    )
  ) {
    throw new Error(
      "Invalid proof ID"
    );
  }

  const input =
    reviewProofSchema.parse(data);

  const proof =
    await Proof.findOne({ _id: proofId, deletedAt: null });

  if (!proof) {
    throw new Error(
      "Proof not found"
    );
  }

  proof.status = input.status;

  proof.rejectionReason =
    input.status === "Rejected"
      ? input.rejectionReason
      : undefined;

  if (reviewerId && mongoose.Types.ObjectId.isValid(reviewerId)) {
    proof.reviewedBy =
      new mongoose.Types.ObjectId(
        reviewerId
      );
  }

  proof.reviewedAt = new Date();

  await proof.save();

  if (proof.campaignId) {
    try {
      const { Campaign } = await import("../campaigns/campaign.model.js");
      if (input.status === "Complete") {
        await Campaign.findByIdAndUpdate(proof.campaignId, {
          status: "Completed",
          isPowUpdated: true,
        });
        await CampaignPow.findOneAndUpdate(
          { campaignId: proof.campaignId },
          {
            campaignId: proof.campaignId,
            status: "Complete",
            message: "Campaign status has been saved as Complete for this campaign's POW.",
            savedAt: new Date(),
            deletedAt: null,
          },
          { upsert: true }
        );
      } else if (input.status === "Rejected") {
        await Campaign.findByIdAndUpdate(proof.campaignId, {
          status: "Rejected",
          isPowUpdated: true,
        });
        await CampaignPow.findOneAndUpdate(
          { campaignId: proof.campaignId },
          {
            campaignId: proof.campaignId,
            status: "Rejected",
            message: "Campaign status has been saved as Rejected for this campaign's POW.",
            savedAt: new Date(),
            deletedAt: null,
          },
          { upsert: true }
        );
      }
    } catch {
      // ignore
    }
  }

  const updatedProof = await Proof.findById(proof._id)
    .populate("campaignId", "name campaignCode")
    .populate("vendorId", "name primaryContact companyName")
    .lean();

  return updatedProof || proof;
}

// =====================================================
// Get Campaigns By Vendor
// =====================================================

export async function getCampaignsByVendor(vendorId: string) {
  if (!mongoose.Types.ObjectId.isValid(vendorId)) {
    return [];
  }

  const vId = new mongoose.Types.ObjectId(vendorId);

  // 1. Find campaigns from Purchase Orders
  const { PurchaseOrder } = await import(
    "../purchase-orders/purchase-order.model.js"
  );
  const poCampaignIds = await PurchaseOrder.find({
    vendorId: vId,
    campaignId: { $ne: null },
  }).distinct("campaignId");

  // 2. Find campaigns from Proofs
  const proofCampaignIds = await Proof.find({
    vendorId: vId,
    campaignId: { $ne: null },
    deletedAt: null,
  }).distinct("campaignId");

  // Combine unique valid ObjectIds
  const allIds = Array.from(
    new Set(
      [...poCampaignIds, ...proofCampaignIds].map((id) =>
        String(id)
      )
    )
  ).filter((id) => mongoose.Types.ObjectId.isValid(id));

  if (!allIds.length) {
    return [];
  }

  const { Campaign } = await import(
    "../campaigns/campaign.model.js"
  );
  return Campaign.find({
    _id: {
      $in: allIds.map(
        (id) => new mongoose.Types.ObjectId(id)
      ),
    },
  })
    .select("name campaignCode city startDate endDate status")
    .sort({ name: 1 })
    .lean();
}

// =====================================================
// Sync / Save Campaign POW
// =====================================================

export async function syncCampaignPow(campaignId: string, userId?: string) {
  if (!mongoose.Types.ObjectId.isValid(campaignId)) {
    throw new Error("Invalid campaign ID");
  }

  const { Campaign } = await import(
    "../campaigns/campaign.model.js"
  );
  const campaign = await Campaign.findById(campaignId);
  if (!campaign) {
    throw new Error("Campaign not found");
  }

  const cStatus = (campaign.status || "").toLowerCase().trim();
  let proofStatus: "Complete" | "Rejected" = "Complete";
  if (
    cStatus === "rejected" ||
    cStatus === "campaign rejected" ||
    cStatus === "cancelled"
  ) {
    proofStatus = "Rejected";
  }

  const location = campaign.city
    ? `${campaign.city}${campaign.state ? `, ${campaign.state}` : ""}`
    : campaign.name || "Campaign Location";

  const message =
    proofStatus === "Complete"
      ? "Campaign status has been saved as Complete for this campaign's POW."
      : "Campaign status has been saved as Rejected for this campaign's POW.";

  const record = await CampaignPow.findOneAndUpdate(
    { campaignId: new mongoose.Types.ObjectId(campaignId) },
    {
      campaignId: new mongoose.Types.ObjectId(campaignId),
      campaignCode: campaign.campaignCode,
      campaignName: campaign.name,
      status: proofStatus,
      locationName: location,
      message,
      savedAt: new Date(),
      // Re-saving a campaign's POW brings back a previously deleted record.
      deletedAt: null,
      savedBy:
        userId && mongoose.Types.ObjectId.isValid(userId)
          ? new mongoose.Types.ObjectId(userId)
          : undefined,
    },
    { upsert: true, returnDocument: 'after' }
  );

  campaign.isPowUpdated = true;
  campaign.powUpdatedAt = new Date();
  await campaign.save();

  return record;
}

export async function getAllCampaignPows() {
  return CampaignPow.find({ deletedAt: null }).sort({ savedAt: -1 }).lean();
}

export async function getCampaignPow(campaignId: string) {
  if (!mongoose.Types.ObjectId.isValid(campaignId)) return null;
  return CampaignPow.findOne({
    campaignId: new mongoose.Types.ObjectId(campaignId),
    deletedAt: null,
  }).lean();
}

// =====================================================
// Delete (soft) — proof photo / Campaign POW record
// =====================================================

/**
 * Deleted proofs and Campaign POW records stay (hidden) for this many days so a
 * mistaken delete can still be recovered; then `purgeDeletedProofs` removes them
 * for good — for proofs, including their image files in storage.
 */
export const PROOF_TRASH_RETENTION_DAYS = 14;

/**
 * Permanently removes proofs and Campaign POW records deleted more than
 * PROOF_TRASH_RETENTION_DAYS ago: the original + watermarked image files from
 * storage, then the database records. Run daily by the `proof-purge` job.
 * A file that can't be removed (storage down) keeps its record, so the next run
 * retries instead of leaving an orphaned file nobody can find.
 */
export async function purgeDeletedProofs(now: Date = new Date()): Promise<{
  proofs: number;
  files: number;
  campaignPows: number;
  failed: number;
}> {
  const cutoff = new Date(now.getTime() - PROOF_TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const expired = await Proof.find({ deletedAt: { $ne: null, $lte: cutoff } })
    .select("originalImageKey watermarkedImageKey")
    .lean();

  let proofs = 0;
  let files = 0;
  let failed = 0;
  for (const proof of expired) {
    const keys = [proof.originalImageKey, proof.watermarkedImageKey].filter(
      (k): k is string => typeof k === "string" && k.trim() !== "",
    );
    let ok = true;
    for (const key of keys) {
      try {
        if (await fileService.exists(key)) {
          await fileService.remove(key);
          files += 1;
        }
      } catch (error) {
        ok = false;
        console.error(`[proof-purge] could not remove file for proof ${String(proof._id)}:`, error);
      }
    }
    if (!ok) {
      failed += 1;
      continue;
    }
    await Proof.deleteOne({ _id: proof._id, deletedAt: { $ne: null } });
    proofs += 1;
  }

  const pows = await CampaignPow.deleteMany({ deletedAt: { $ne: null, $lte: cutoff } });

  return { proofs, files, campaignPows: pows.deletedCount ?? 0, failed };
}

function daysLeftUntilPurge(deletedAt: Date | null | undefined, now = Date.now()): number {
  if (!deletedAt) return 0;
  const purgeAt = new Date(deletedAt).getTime() + PROOF_TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  return Math.max(0, Math.ceil((purgeAt - now) / (24 * 60 * 60 * 1000)));
}

/**
 * "Recently deleted": proofs (photos only — not bare link records) and Campaign
 * POW records deleted within the retention window, newest first.
 */
export async function listDeletedProofs() {
  const now = Date.now();
  const [proofs, pows] = await Promise.all([
    Proof.find({
      deletedAt: { $ne: null },
      originalImageKey: { $exists: true, $nin: [null, ""] },
    })
      .sort({ deletedAt: -1 })
      .populate("campaignId", "name campaignCode")
      .populate("vendorId", "name companyName")
      .populate("deletedBy", "name")
      .select("locationName status capturedAt createdAt campaignId vendorId deletedAt deletedBy")
      .lean(),
    CampaignPow.find({ deletedAt: { $ne: null } })
      .sort({ deletedAt: -1 })
      .populate("deletedBy", "name")
      .lean(),
  ]);

  const nameOf = (v: unknown): string | null =>
    v && typeof v === "object" && "name" in v ? String((v as { name?: string }).name ?? "") || null : null;

  return {
    retentionDays: PROOF_TRASH_RETENTION_DAYS,
    proofs: proofs.map((p: any) => ({
      id: String(p._id),
      locationName: p.locationName ?? "",
      status: p.status ?? "Pending",
      campaignName: p.campaignId?.name ?? null,
      campaignCode: p.campaignId?.campaignCode ?? null,
      vendorName: p.vendorId?.companyName || p.vendorId?.name || null,
      capturedAt: p.capturedAt ?? p.createdAt ?? null,
      deletedAt: p.deletedAt,
      deletedByName: nameOf(p.deletedBy),
      daysLeft: daysLeftUntilPurge(p.deletedAt, now),
    })),
    campaignPows: pows.map((r: any) => ({
      id: String(r._id),
      campaignName: r.campaignName,
      campaignCode: r.campaignCode ?? null,
      status: r.status,
      savedAt: r.savedAt ?? null,
      deletedAt: r.deletedAt,
      deletedByName: nameOf(r.deletedBy),
      daysLeft: daysLeftUntilPurge(r.deletedAt, now),
    })),
  };
}

/** Undo a proof delete (within the retention window). The upload link stays closed. */
export async function restoreProof(proofId: string) {
  if (!mongoose.Types.ObjectId.isValid(proofId)) {
    throw new Error("Invalid proof ID");
  }
  const proof = await Proof.findOneAndUpdate(
    { _id: proofId, deletedAt: { $ne: null } },
    { $set: { deletedAt: null }, $unset: { deletedBy: 1 } },
    { returnDocument: 'after' }
  );
  if (!proof) {
    throw new Error("Deleted proof not found (it may already have been permanently removed)");
  }
  return { _id: proof._id };
}

/** Undo a Campaign POW delete; the campaign is marked as having its POW again. */
export async function restoreCampaignPow(powId: string) {
  if (!mongoose.Types.ObjectId.isValid(powId)) {
    throw new Error("Invalid Campaign POW ID");
  }
  const record = await CampaignPow.findOneAndUpdate(
    { _id: powId, deletedAt: { $ne: null } },
    { $set: { deletedAt: null }, $unset: { deletedBy: 1 } },
    { returnDocument: 'after' }
  );
  if (!record) {
    throw new Error("Deleted Campaign POW record not found (it may already have been permanently removed)");
  }
  try {
    const { Campaign } = await import("../campaigns/campaign.model.js");
    await Campaign.findByIdAndUpdate(record.campaignId, { isPowUpdated: true });
  } catch {
    // ignore
  }
  return { _id: record._id };
}

function toDeletedBy(userId?: string) {
  return userId && mongoose.Types.ObjectId.isValid(userId)
    ? new mongoose.Types.ObjectId(userId)
    : undefined;
}

export async function deleteProof(proofId: string, userId?: string) {
  if (!mongoose.Types.ObjectId.isValid(proofId)) {
    throw new Error("Invalid proof ID");
  }

  const proof = await Proof.findOneAndUpdate(
    { _id: proofId, deletedAt: null },
    {
      deletedAt: new Date(),
      deletedBy: toDeletedBy(userId),
      // A deleted link record must not accept further uploads.
      proofLinkActive: false,
    },
    { returnDocument: 'after' }
  );

  if (!proof) {
    throw new Error("Proof not found");
  }

  return { _id: proof._id };
}

export async function deleteCampaignPow(powId: string, userId?: string) {
  if (!mongoose.Types.ObjectId.isValid(powId)) {
    throw new Error("Invalid Campaign POW ID");
  }

  const record = await CampaignPow.findOneAndUpdate(
    { _id: powId, deletedAt: null },
    { deletedAt: new Date(), deletedBy: toDeletedBy(userId) },
    { returnDocument: 'after' }
  );

  if (!record) {
    throw new Error("Campaign POW record not found");
  }

  // The campaign no longer has a saved POW.
  try {
    const { Campaign } = await import("../campaigns/campaign.model.js");
    await Campaign.findByIdAndUpdate(record.campaignId, {
      isPowUpdated: false,
    });
  } catch {
    // ignore
  }

  return { _id: record._id };
}