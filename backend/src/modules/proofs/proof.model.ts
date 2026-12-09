import mongoose, {
  Document,
  Schema,
} from "mongoose";

export type ProofStatus =
  | "Pending"
  | "Approved"
  | "Complete"
  | "Rejected";

export interface IProof extends Document {
  taskId?: mongoose.Types.ObjectId;
  campaignId?: mongoose.Types.ObjectId;
  vendorId?: mongoose.Types.ObjectId;
  atrId?: mongoose.Types.ObjectId;

  originalImageKey?: string;
  locationName?: string;

  gps?: {
    lat: number;
    lng: number;
  };

  gpsAccuracy?: number;

  capturedAt?: Date;

  uploadedBy?: mongoose.Types.ObjectId;

  deviceInfo?: string;

  status?: ProofStatus;

  watermarkedImageKey?: string;
  watermarkedAt?: Date;

  rejectionReason?: string;

  reviewedBy?: mongoose.Types.ObjectId;
  reviewedAt?: Date;

  proofLinkToken?: string;
  proofLinkUses?: number;
  proofLinkMaxUses?: number;
  proofLinkActive?: boolean;
  proofLinkExpiresAt?: Date;
  proofLinkCreatedBy?: mongoose.Types.ObjectId;

  /**
   * Soft delete marker: deleted proofs are hidden, then permanently removed
   * (record + image files) PROOF_TRASH_RETENTION_DAYS later by the proof-purge job.
   */
  deletedAt?: Date | null;
  deletedBy?: mongoose.Types.ObjectId;
}

const proofSchema =
  new Schema<IProof>(
    {
      taskId: {
        type: Schema.Types.ObjectId,
        index: true,
      },

      campaignId: {
        type: Schema.Types.ObjectId,
        ref: "Campaign",
        index: true,
      },

      vendorId: {
        type: Schema.Types.ObjectId,
        ref: "Vendor",
        index: true,
      },

      atrId: {
        type: Schema.Types.ObjectId,
        index: true,
      },

      originalImageKey: {
        type: String,
      },

      locationName: {
        type: String,
      },

      gps: {
        lat: Number,
        lng: Number,
      },

      gpsAccuracy: Number,

      capturedAt: Date,

      uploadedBy: {
        type: Schema.Types.ObjectId,
      },

      deviceInfo: String,

      status: {
        type: String,
        enum: [
          "Pending",
          "Approved",
          "Complete",
          "Rejected",
        ],
        default: "Pending",
        index: true,
      },

      watermarkedImageKey: String,

      watermarkedAt: Date,

      rejectionReason: String,

      reviewedBy: {
        type: Schema.Types.ObjectId,
      },

      reviewedAt: Date,

      proofLinkToken: {
        type: String,
        unique: true,
        sparse: true,
        index: true,
      },

      proofLinkUses: {
        type: Number,
        default: 0,
      },

      proofLinkMaxUses: {
        type: Number,
        default: 2,
      },

      proofLinkActive: {
        type: Boolean,
        default: true,
        index: true,
      },

      proofLinkExpiresAt: {
        type: Date,
        index: true,
      },

      proofLinkCreatedBy: {
        type: Schema.Types.ObjectId,
      },

      deletedAt: {
        type: Date,
        default: null,
        index: true,
      },

      deletedBy: {
        type: Schema.Types.ObjectId,
        ref: "User",
      },
    },
    {
      timestamps: true,
    }
  );

export const Proof =
  mongoose.model<IProof>(
    "Proof",
    proofSchema
  );

export interface ICampaignPow extends Document {
  campaignId: mongoose.Types.ObjectId;
  campaignCode?: string;
  campaignName: string;
  status: "Complete" | "Rejected";
  locationName?: string;
  message?: string;
  savedAt: Date;
  savedBy?: mongoose.Types.ObjectId;
  /** Soft delete marker; cleared again if the campaign's POW is re-saved. */
  deletedAt?: Date | null;
  deletedBy?: mongoose.Types.ObjectId;
}

const campaignPowSchema = new Schema<ICampaignPow>(
  {
    campaignId: {
      type: Schema.Types.ObjectId,
      ref: "Campaign",
      required: true,
      unique: true,
      index: true,
    },
    campaignCode: String,
    campaignName: {
      type: String,
      required: true,
    },
    status: {
      type: String,
      enum: ["Complete", "Rejected"],
      required: true,
    },
    locationName: String,
    message: String,
    savedAt: {
      type: Date,
      default: Date.now,
    },
    savedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    deletedAt: {
      type: Date,
      default: null,
    },
    deletedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
  },
  {
    timestamps: true,
  }
);

export const CampaignPow =
  mongoose.models.CampaignPow ||
  mongoose.model<ICampaignPow>("CampaignPow", campaignPowSchema);