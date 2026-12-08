import { Schema, model, Types } from "mongoose";
import { basePlugin, type BaseDocument } from "../../core/db/basePlugin.js";

export enum CampaignStatus {
  DRAFT = "Draft",
  APPROVED = "Approved",
  IN_PROGRESS = "InProgress",
  COMPLETED = "Completed",
  COMPLETE = "Complete",
  CANCELLED = "Cancelled",
  // Statuses used by the Campaigns UI
  IN_PROGRESS_UI = "In Progress",
  CAMPAIGN_LIVE = "Campaign Live",
  CAMPAIGN_END = "Campaign End",
  REJECTED = "Rejected",
}

export interface ICampaign extends BaseDocument {
  campaignCode: string;
  name: string;

  // Either a linked lead, or a manually typed client name (not linked to any lead).
  leadId?: Types.ObjectId;
  clientName?: string;
  quotationId?: Types.ObjectId;
  quotationNo?: string;
  quotationName?: string;
  piNo?: string;

  city: string;
  state?: string;

  startDate: Date;
  endDate: Date;

  siteIds: Types.ObjectId[];

  // All money is stored in paise.
  contractedValue: number;

  status: CampaignStatus;

  assignedManager?: Types.ObjectId;
  rejectionReason?: string;
  isPowUpdated?: boolean;
  powUpdatedAt?: Date;
}

const campaignSchema = new Schema<ICampaign>(
  {
    campaignCode: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
    },

    name: {
      type: String,
      required: true,
      trim: true,
    },

    leadId: {
      type: Schema.Types.ObjectId,
      ref: "Lead",
      required: false,
      index: true,
    },

    clientName: {
      type: String,
      trim: true,
      default: "",
    },

   quotationId: {
  type: Schema.Types.ObjectId,
  ref: "Quotation",
  required: false,
},

    quotationNo: {
      type: String,
      trim: true,
      default: "",
    },

    quotationName: {
      type: String,
      trim: true,
      default: "",
    },

    piNo: {
      type: String,
      trim: true,
      default: "",
    },

    city: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    state: {
      type: String,
      trim: true,
      default: "",
    },

    startDate: {
      type: Date,
      required: true,
    },

    endDate: {
      type: Date,
      required: true,
    },

    siteIds: [
      {
        type: Schema.Types.ObjectId,
        ref: "Site",
      },
    ],

    contractedValue: {
      type: Number,
      required: true,
      min: 0,
    },

    status: {
      type: String,
      enum: Object.values(CampaignStatus),
      default: CampaignStatus.DRAFT,
      required: true,
      index: true,
    },

    assignedManager: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: undefined,
      index: true,
    },

    rejectionReason: {
      type: String,
      trim: true,
      default: "",
    },
    isPowUpdated: {
      type: Boolean,
      default: false,
      index: true,
    },
    powUpdatedAt: {
      type: Date,
    },
  }
);

campaignSchema.plugin(basePlugin);

// One campaign per quotation. Campaigns created by hand have no quotation, so only
// real quotation ids are checked (a plain unique index treats every empty one as a
// duplicate "null"; `sparse` still would whenever a null is stored).
campaignSchema.index(
  { quotationId: 1 },
  { unique: true, partialFilterExpression: { quotationId: { $type: "objectId" } } },
);

campaignSchema.index({
  status: 1,
  city: 1,
  startDate: 1,
  endDate: 1,
});

campaignSchema.pre("validate", function () {
  if (!this.leadId && !this.clientName?.trim()) {
    throw new Error("Either a lead or a client name is required");
  }
  if (this.startDate && this.endDate) {
    if (this.endDate <= this.startDate) {
      throw new Error("endDate must be after startDate");
    }
  }
});

export const Campaign = model<ICampaign>(
  "Campaign",
  campaignSchema,
);

export default Campaign;
