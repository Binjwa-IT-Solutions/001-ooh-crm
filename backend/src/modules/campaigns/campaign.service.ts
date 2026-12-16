import { ClientSession, Types } from "mongoose";

import { withOptionalTransaction } from "../../core/db/transaction.js";

import Campaign, {
  CampaignStatus,
  ICampaign,
  type CampaignSiteItem,
} from "./campaign.model.js";

import { Quotation } from "../quotations/quotations.model.js";
import { Lead } from "../leads/leads.model.js";
import { Site } from "../sites/site.model.js";
import { AuthUser } from "../../core/auth/auth-model.js";
import { checkSitesExist } from "../sites/site.service.js";
import { employeeService } from "../employees/employees.service.js";

/* -------------------------------------------------------------------------- */
/* Types                                                                      */
/* -------------------------------------------------------------------------- */

type RequestContext = {
  userId: Types.ObjectId | string;
  role?: string;
};

/**
 * Site (ATR) fields shown with a campaign. Sites have no name/code: they are identified by
 * ATR No., location, city / state, media type and vendor.
 */
const SITE_FIELDS =
  "atrNo location city state mediaType quantity vendorName availability startDate endDate";

type CreateCampaignInput = {
  name: string;
  leadId?: string | null;
  clientName?: string;
  quotationId?: string;
  quotationNo?: string;
  quotationName?: string;
  piNo?: string;
  state?: string;
  city: string;
  startDate: Date;
  endDate: Date;
  siteIds?: string[];
  contractedValue?: number;
  mediaType?: "ATL" | "BTL";
  siteItems?: CampaignSiteItem[];
  status?: CampaignStatus;
  assignedManager?: string;
};

type CampaignFilters = {
  status?: CampaignStatus;
  leadId?: string;
  state?: string;
  city?: string;
  manager?: string;
  startDate?: Date;
  endDate?: Date;
  search?: string;
  myCampaigns?: boolean;
  agentId?: string;
  tab?: "all" | "live" | "closed" | "renewals";
};

const CLOSED_STATUSES = [
  CampaignStatus.COMPLETED,
  CampaignStatus.COMPLETE,
  CampaignStatus.CANCELLED,
  CampaignStatus.CAMPAIGN_END,
  CampaignStatus.REJECTED,
];

/* -------------------------------------------------------------------------- */
/* Status Transitions                                                         */
/* -------------------------------------------------------------------------- */

const ALL_TARGET_STATUSES = [
  "Campaign Live",
  "In Progress",
  "InProgress",
  "Campaign End",
  "Complete",
  "Completed",
  "Rejected",
  "Draft",
  "Approved",
  "Cancelled",
];

const STATUS_TRANSITIONS: Record<string, string[]> = {
  "In Progress": ALL_TARGET_STATUSES,
  "InProgress": ALL_TARGET_STATUSES,
  "Campaign Live": ALL_TARGET_STATUSES,
  "Campaign End": ALL_TARGET_STATUSES,
  "Complete": ALL_TARGET_STATUSES,
  "Completed": ALL_TARGET_STATUSES,
  "Rejected": ALL_TARGET_STATUSES,
  "Draft": ALL_TARGET_STATUSES,
  "Approved": ALL_TARGET_STATUSES,
  "Cancelled": ALL_TARGET_STATUSES,
};

/* -------------------------------------------------------------------------- */
/* Validation Helpers                                                         */
/* -------------------------------------------------------------------------- */

function assertValidDates(
  start: Date,
  end: Date,
) {
  if (end <= start) {
    throw new Error(
      "endDate must be after startDate",
    );
  }
}

/* -------------------------------------------------------------------------- */
/* Campaign Code                                                              */
/* -------------------------------------------------------------------------- */

export async function generateCampaignCode(
  session?: ClientSession,
) {
  const year = new Date().getFullYear();

  let query = Campaign.findOne({
    campaignCode: new RegExp(
      `^MO-C-${year}-`,
    ),
  }).sort({
    campaignCode: -1,
  });

  if (session) {
    query = query.session(session);
  }

  const last = await query.lean();

  const number = last?.campaignCode
    ? Number(
        last.campaignCode.split("-").pop(),
      ) + 1
    : 1;

  return `MO-C-${year}-${String(
    number,
  ).padStart(4, "0")}`;
}

/* -------------------------------------------------------------------------- */
/* Validate Sites                                                             */
/* -------------------------------------------------------------------------- */

async function validateSitesExist(
  siteIds: string[],
  session?: ClientSession,
) {
  if (!siteIds.length) {
    throw new Error(
      "Campaign must have at least one site",
    );
  }

  const {
    valid,
    missingIds,
  } = await checkSitesExist(
    siteIds,
    session,
  );

  if (!valid) {
    throw new Error(
      `Site(s) not found or invalid: ${missingIds.join(
        ", ",
      )}`,
    );
  }
}

/* -------------------------------------------------------------------------- */
/* Identify Invalid Sites                                                     */
/* -------------------------------------------------------------------------- */

export async function identifyInvalidSites(): Promise<
  Array<{
    campaignId: string;
    campaignCode: string;
    invalidSites: string[];
  }>
> {
  const campaigns =
    await Campaign.find().lean();

  const allSiteIds =
    campaigns.flatMap(
      (campaign) =>
        (campaign.siteIds || []).map(
          String,
        ),
    );

  const uniqueIds = [
    ...new Set(allSiteIds),
  ];

  const {
    missingIds,
  } = await checkSitesExist(
    uniqueIds,
  );

  const missingSet =
    new Set(missingIds);

  const result: Array<{
    campaignId: string;
    campaignCode: string;
    invalidSites: string[];
  }> = [];

  for (const campaign of campaigns) {
    const invalidSites =
      (campaign.siteIds || []).filter(
        (siteId: any) =>
          missingSet.has(
            siteId.toString(),
          ),
      );

    if (invalidSites.length > 0) {
      result.push({
        campaignId: String(
          campaign._id,
        ),
        campaignCode:
          campaign.campaignCode,
        invalidSites:
          invalidSites.map((id) =>
            String(id),
          ),
      });
    }
  }

  return result;
}

/* -------------------------------------------------------------------------- */
/* Repair Invalid Sites                                                       */
/* -------------------------------------------------------------------------- */

export async function repairInvalidSites(): Promise<
  Array<{
    campaignId: string;
    campaignCode: string;
    removed: number;
  }>
> {
  const campaigns =
    await Campaign.find().lean();

  const allIds =
    campaigns.flatMap(
      (campaign) =>
        (campaign.siteIds || []).map(
          String,
        ),
    );

  const uniqueIds = [
    ...new Set(allIds),
  ];

  const {
    missingIds,
  } = await checkSitesExist(
    uniqueIds,
  );

  const missingSet =
    new Set(missingIds);

  const repaired: Array<{
    campaignId: string;
    campaignCode: string;
    removed: number;
  }> = [];

  for (const campaign of campaigns) {
    const validSites =
      (campaign.siteIds || []).filter(
        (siteId: any) =>
          !missingSet.has(
            siteId.toString(),
          ),
      );

    const invalidCount =
      (campaign.siteIds || []).length -
      validSites.length;

    if (invalidCount === 0) {
      continue;
    }

    if (validSites.length === 0) {
      console.warn(
        `Campaign ${campaign.campaignCode} has no valid sites — skipping to prevent data loss`,
      );

      continue;
    }

    await Campaign.updateOne(
      {
        _id: campaign._id,
      },
      {
        siteIds: validSites,
      },
    );

    repaired.push({
      campaignId: String(
        campaign._id,
      ),
      campaignCode:
        campaign.campaignCode,
      removed: invalidCount,
    });
  }

  return repaired;
}

/* -------------------------------------------------------------------------- */
/* Create Campaign                                                            */
/* -------------------------------------------------------------------------- */

export async function createCampaign(
  input: CreateCampaignInput,
  ctx: RequestContext,
): Promise<ICampaign> {
  assertValidDates(
    input.startDate,
    input.endDate,
  );

  return withOptionalTransaction(
    async (session) => {
      let quotation = null;

      /*
       * Quotation is optional for normal
       * campaign creation.
       */

      if (
        input.quotationId &&
        Types.ObjectId.isValid(
          input.quotationId,
        )
      ) {
        quotation =
          await Quotation.findOne({
            _id: input.quotationId,
            deletedAt: null,
          }).session(
            session ?? null,
          );

        /*
         * If quotation exists, make sure
         * another campaign is not already
         * linked to it.
         */

        if (quotation) {
          const existing =
            await Campaign.findOne({
              quotationId:
                quotation._id,
            }).session(
              session ?? null,
            );

          if (existing) {
            return existing;
          }
        }
      }

      /* -------------------------- Validate Sites ------------------------- */

      // Sites are optional. If none are passed but a quotation is
      // linked, fall back to the quotation's sites.
      let siteIds = input.siteIds ?? [];
      if (siteIds.length === 0 && quotation?.sites?.length) {
        siteIds = quotation.sites
          .map((s: any) => String(s.siteId))
          .filter((id: string) => Types.ObjectId.isValid(id));
      }

      if (siteIds.length > 0) {
        await validateSitesExist(
          siteIds,
          session ?? undefined,
        );
      }

      /* --------------------------- Validate Lead ------------------------ */

      // Either a linked lead or a manual client name (saved as-is).
      const manualClientName = input.clientName?.trim() || "";

      if (input.leadId) {
        if (!Types.ObjectId.isValid(input.leadId)) {
          throw new Error("Invalid lead id");
        }
      } else if (!manualClientName) {
        throw new Error("Client is required");
      }

      /* ----------------------- Validate Manager -------------------------- */

      let assignedManager:
        | Types.ObjectId
        | undefined;

      if (input.assignedManager) {
        if (
          !Types.ObjectId.isValid(
            input.assignedManager,
          )
        ) {
          throw new Error(
            "Invalid assigned manager id",
          );
        }

        assignedManager =
          new Types.ObjectId(
            input.assignedManager,
          );
      }

      /* -------------------------- Create Campaign ------------------------ */

      const campaign =
        new Campaign({
          campaignCode:
            await generateCampaignCode(
              session,
            ),

          name: input.name,

          leadId: input.leadId
            ? new Types.ObjectId(input.leadId)
            : undefined,

          clientName: input.leadId ? "" : manualClientName,

          quotationId:
            quotation?._id,

          quotationNo:
            input.quotationNo || quotation?.quoteNumber || "",

          quotationName:
            input.quotationName || "",

          piNo:
            input.piNo || "",

          state:
            input.state || "",

          city: input.city,

          startDate:
            input.startDate,

          endDate:
            input.endDate,

          siteIds:
            siteIds.map(
              (id) =>
                new Types.ObjectId(id),
            ),

          contractedValue:
            input.contractedValue ?? 0,

          ...(input.mediaType ? { mediaType: input.mediaType } : {}),

          siteItems: input.siteItems ?? [],

          status:
            input.status || CampaignStatus.IN_PROGRESS_UI,

          assignedManager,
        });

      await campaign.save({
        session,
      });

      await campaign.populate([
        { path: "leadId", select: "companyName contactPerson email mobile city" },
        { path: "assignedManager", select: "name email role" },
        { path: "siteIds", select: SITE_FIELDS },
      ]);

      return campaign;
    },
  );
}

/* -------------------------------------------------------------------------- */
/* Create Campaign From Quotation                                             */
/* -------------------------------------------------------------------------- */

export async function createFromQuotation(
  quotationId: string,
  ctx: RequestContext,
): Promise<ICampaign> {
  return withOptionalTransaction(
    async (session) => {
      if (
        !Types.ObjectId.isValid(
          quotationId,
        )
      ) {
        throw new Error(
          "Invalid quotation id",
        );
      }

      const quotation =
        await Quotation.findOne({
          _id: quotationId,
          deletedAt: null,
        }).session(
          session ?? null,
        );

      if (!quotation) {
        throw new Error(
          "Quotation not found",
        );
      }

      const existing =
        await Campaign.findOne({
          quotationId:
            quotation._id,
        }).session(
          session ?? null,
        );

      if (existing) {
        return existing;
      }

      const sites =
        quotation.sites ?? [];

      if (!sites.length) {
        throw new Error(
          "Quotation has no sites",
        );
      }

      const startDate =
        new Date(
          Math.min(
            ...sites.map((site) =>
              new Date(
                site.startDate || Date.now(),
              ).getTime(),
            ),
          ),
        );

      const endDate =
        new Date(
          Math.max(
            ...sites.map((site) =>
              new Date(
                site.endDate || (Date.now() + (site.days || 30) * 86400000),
              ).getTime(),
            ),
          ),
        );

      assertValidDates(
        startDate,
        endDate,
      );

      /* -------------------------- Validate Sites ------------------------- */

      // Sites typed in by hand on the quotation have no site record to link.
      const linkedSiteIds = sites
        .map((site) => site.siteId)
        .filter((id): id is Types.ObjectId => Boolean(id));

      if (linkedSiteIds.length > 0) {
        await validateSitesExist(
          linkedSiteIds.map(String),
          session ?? undefined,
        );
      }

      /* -------------------------- Resolve City & State ------------------- */

      let campaignCity = quotation.clientCity?.trim() || "";
      let campaignState = quotation.clientState?.trim() || "";
      let assignedManager: Types.ObjectId | undefined = undefined;

      if (quotation.leadId) {
        const leadDoc = await Lead.findById(quotation.leadId)
          .session(session ?? null)
          .lean();
        if (leadDoc) {
          if (!campaignCity) {
            campaignCity = leadDoc.city?.trim() || leadDoc.qualification?.city?.trim() || "";
          }
          if (leadDoc.assignedTo && Types.ObjectId.isValid(leadDoc.assignedTo)) {
            assignedManager = new Types.ObjectId(leadDoc.assignedTo);
          }
        }
      }

      if ((!campaignCity || !campaignState) && linkedSiteIds.length > 0) {
        const siteDoc = await Site.findById(linkedSiteIds[0])
          .session(session ?? null)
          .lean();
        if (siteDoc) {
          if (!campaignCity) {
            campaignCity = siteDoc.city?.trim() || "";
          }
          if (!campaignState) {
            campaignState = siteDoc.state?.trim() || "";
          }
        }
      }

      if (!campaignCity) {
        campaignCity = "National";
      }

      /* -------------------------- Create Campaign ------------------------ */

      const campaign =
        new Campaign({
          campaignCode:
            await generateCampaignCode(
              session,
            ),

          name:
            quotation.clientName ||
            "Campaign",

          leadId:
            quotation.leadId,

          quotationId:
            quotation._id,

          quotationNo:
            quotation.quoteNumber || "",

          quotationName:
            quotation.clientName || "",

          state:
            campaignState || "",

          city:
            campaignCity,

          startDate,

          endDate,

          siteIds: linkedSiteIds,

          contractedValue:
            quotation.total,

          status:
            CampaignStatus.DRAFT,

          assignedManager,
        });

      await campaign.save({
        session,
      });

      await campaign.populate([
        { path: "leadId", select: "companyName contactPerson email mobile city" },
        { path: "assignedManager", select: "name email role" },
        { path: "siteIds", select: SITE_FIELDS },
      ]);

      return campaign;
    },
  );
}

/* -------------------------------------------------------------------------- */
/* Campaign List                                                              */
/* -------------------------------------------------------------------------- */

export async function listCampaigns(
  filters: CampaignFilters,
  ctx: RequestContext,
) {
  const query: Record<string, any> = {};

  /* --------------------------- Agent / My Campaigns Scoping ----------------- */
  const targetAgentId =
    filters.agentId || (filters.myCampaigns ? ctx.userId : undefined);

  if (targetAgentId && Types.ObjectId.isValid(targetAgentId)) {
    const agentLeads = await Lead.find({
      $or: [
        { assignedTo: new Types.ObjectId(targetAgentId) },
        { createdBy: new Types.ObjectId(targetAgentId) },
      ],
    })
      .select("_id")
      .lean();

    const agentLeadIds = agentLeads.map((l) => l._id);
    if (agentLeadIds.length === 0) {
      return [];
    }

    if (filters.leadId && Types.ObjectId.isValid(filters.leadId)) {
      const requestedId = new Types.ObjectId(filters.leadId);
      const isOwned = agentLeadIds.some((id) => id.equals(requestedId));
      if (!isOwned) {
        return [];
      }
      query.leadId = requestedId;
    } else {
      query.leadId = { $in: agentLeadIds };
    }
  } else if (filters.leadId && Types.ObjectId.isValid(filters.leadId)) {
    query.leadId = new Types.ObjectId(filters.leadId);
  }

  /* --------------------------- Tab Filters (Live / Closed / Renewals) -------- */
  if (filters.tab === "live") {
    query.status = {
      $in: [
        CampaignStatus.IN_PROGRESS,
        CampaignStatus.IN_PROGRESS_UI,
        CampaignStatus.CAMPAIGN_LIVE,
      ],
    };
  } else if (filters.tab === "closed") {
    query.status = {
      $in: CLOSED_STATUSES,
    };
  } else if (filters.tab === "renewals") {
    const now = new Date();
    const in7Days = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    query.status = {
      $nin: CLOSED_STATUSES,
    };
    query.endDate = { $gte: now, $lte: in7Days };
  } else if (filters.status) {
    query.status = filters.status;
  }

  if (filters.state?.trim()) {
    query.state = new RegExp(
      filters.state.trim(),
      "i",
    );
  }

  if (filters.city?.trim()) {
    query.city = new RegExp(
      filters.city.trim(),
      "i",
    );
  }

  if (filters.manager?.trim()) {
    const trimmedManager = filters.manager.trim();
    if (Types.ObjectId.isValid(trimmedManager)) {
      query.assignedManager = new Types.ObjectId(trimmedManager);
    } else {
      const matchingManagers = await AuthUser.find({
        name: new RegExp(trimmedManager, "i"),
      })
        .select("_id")
        .lean();
      query.assignedManager = { $in: matchingManagers.map((m) => m._id) };
    }
  }

  /*
   * Date filtering.
   *
   * If both dates are supplied, find campaigns
   * whose start date falls within the range.
   */
  if (filters.startDate || filters.endDate) {
    query.startDate = {};

    if (filters.startDate) {
      query.startDate.$gte = filters.startDate;
    }

    if (filters.endDate) {
      query.startDate.$lte = filters.endDate;
    }
  }

  /*
   * Search filtering across Campaign name, campaign code, city,
   * Lead (company name, contact person), and Manager name.
   */
  if (filters.search?.trim()) {
    const searchRegex = new RegExp(filters.search.trim(), "i");

    const [matchingLeads, matchingUsers] = await Promise.all([
      Lead.find({
        $or: [
          { companyName: searchRegex },
          { contactPerson: searchRegex },
          { email: searchRegex },
          { mobile: searchRegex },
        ],
      })
        .select("_id")
        .lean(),
      AuthUser.find({
        name: searchRegex,
      })
        .select("_id")
        .lean(),
    ]);

    const leadIds = matchingLeads.map((l) => l._id);
    const userIds = matchingUsers.map((u) => u._id);

    const searchConditions: any[] = [
      { name: searchRegex },
      { campaignCode: searchRegex },
      { city: searchRegex },
      { state: searchRegex },
      { quotationNo: searchRegex },
      { quotationName: searchRegex },
      { clientName: searchRegex },
      { piNo: searchRegex },
    ];

    if (leadIds.length > 0) {
      searchConditions.push({ leadId: { $in: leadIds } });
    }

    if (userIds.length > 0) {
      searchConditions.push({ assignedManager: { $in: userIds } });
    }

    query.$or = searchConditions;
  }

  if (ctx.role === "manager") {
    const scopedUserIds = await employeeService.getScopedUserIds({
      user: { id: String(ctx.userId), role: ctx.role },
    } as any);
    if (scopedUserIds) {
      const teamLeads = await Lead.find({
        deletedAt: null,
        $or: [
          { assignedTo: { $in: scopedUserIds } },
          { claimedBy: { $in: scopedUserIds } },
          { createdBy: { $in: scopedUserIds } },
        ],
      }).select("_id");

      const teamScope = {
        $or: [
          { assignedManager: { $in: scopedUserIds } },
          { leadId: { $in: teamLeads.map((l) => l._id) } },
        ],
      };

      if (query.$or) {
        query.$and = [{ $or: query.$or }, teamScope];
        delete query.$or;
      } else {
        query.$or = teamScope.$or;
      }
    }
  }

  return Campaign.find(query)
    .populate({
      path: "leadId",
      select: "companyName contactPerson email mobile city assignedTo",
      populate: { path: "assignedTo", select: "name email role" },
    })
    .populate(
      "siteIds",
      SITE_FIELDS,
    )
    .populate(
      "assignedManager",
      "name email role",
    )
    .sort({
      createdAt: -1,
    });
}

/* -------------------------------------------------------------------------- */
/* Get Campaign                                                               */
/* -------------------------------------------------------------------------- */

export async function getCampaign(
  id: string,
  ctx: RequestContext,
) {
  if (
    !Types.ObjectId.isValid(id)
  ) {
    throw new Error(
      "Invalid campaign id",
    );
  }

  const campaign =
    await Campaign.findById(id)
      .populate(
        "leadId",
        "companyName contactPerson email mobile city",
      )
      .populate(
        "quotationId",
        "quoteNumber total sites",
      )
      .populate(
        "siteIds",
        SITE_FIELDS,
      )
      .populate(
        "assignedManager",
        "name email role",
      );

  if (!campaign) {
    throw new Error(
      "Campaign not found",
    );
  }

  return campaign;
}

/* -------------------------------------------------------------------------- */
/* Update Campaign                                                            */
/* -------------------------------------------------------------------------- */

export async function updateCampaign(
  id: string,
  input: Partial<CreateCampaignInput>,
  ctx: RequestContext,
): Promise<ICampaign> {
  if (!Types.ObjectId.isValid(id)) {
    throw new Error("Invalid campaign id");
  }

  const campaign = await Campaign.findById(id);
  if (!campaign) {
    throw new Error("Campaign not found");
  }

  const lockedStatuses = [
    "Campaign End",
    "Completed",
    "Complete",
    "Rejected",
    "Cancelled",
  ];
  if (lockedStatuses.includes(campaign.status)) {
    throw new Error(
      `Cannot edit campaign in ${campaign.status} status.`,
    );
  }

  if (input.name !== undefined) campaign.name = input.name;
  if (input.leadId) {
    if (!Types.ObjectId.isValid(input.leadId)) {
      throw new Error("Invalid lead id");
    }
    campaign.leadId = new Types.ObjectId(input.leadId);
    campaign.clientName = "";
  } else if (input.leadId === null || input.clientName !== undefined) {
    // Manual client: unlink any lead and store the typed name as-is.
    if (input.clientName?.trim()) {
      campaign.leadId = undefined;
      campaign.clientName = input.clientName.trim();
    }
  }
  if (input.city !== undefined) campaign.city = input.city;
  if (input.state !== undefined) campaign.state = input.state;
  if (input.quotationNo !== undefined) campaign.quotationNo = input.quotationNo;
  if (input.quotationName !== undefined) campaign.quotationName = input.quotationName;
  if (input.piNo !== undefined) campaign.piNo = input.piNo;
  if (input.status !== undefined) campaign.status = input.status;
  if (input.quotationId !== undefined) {
    campaign.quotationId =
      input.quotationId && Types.ObjectId.isValid(input.quotationId)
        ? new Types.ObjectId(input.quotationId)
        : undefined;
  }
  if (input.startDate !== undefined) campaign.startDate = input.startDate;
  if (input.endDate !== undefined) campaign.endDate = input.endDate;
  if (input.siteIds !== undefined) {
    if (input.siteIds.length > 0) {
      await validateSitesExist(input.siteIds);
    }
    campaign.siteIds = input.siteIds.map((sid) => new Types.ObjectId(sid));
  }
  if (input.contractedValue !== undefined) campaign.contractedValue = input.contractedValue;
  if (input.mediaType !== undefined) campaign.mediaType = input.mediaType;
  if (input.siteItems !== undefined) campaign.siteItems = input.siteItems;
  if (input.assignedManager !== undefined) {
    campaign.assignedManager =
      input.assignedManager && Types.ObjectId.isValid(input.assignedManager)
        ? new Types.ObjectId(input.assignedManager)
        : undefined;
  }

  assertValidDates(campaign.startDate, campaign.endDate);

  await campaign.save();

  await campaign.populate([
    { path: "leadId", select: "companyName contactPerson email mobile city" },
    { path: "assignedManager", select: "name email role" },
    { path: "siteIds", select: SITE_FIELDS },
  ]);

  return campaign;
}

/* -------------------------------------------------------------------------- */
/* Campaign Form Helpers: Managers & Lead Options                             */
/* -------------------------------------------------------------------------- */

export async function listCampaignManagers() {
  return AuthUser.find({ status: "Active" }, "_id name email role")
    .sort({ name: 1 })
    .lean();
}

export async function listCampaignLeadOptions() {
  return Lead.find({ status: { $ne: "Lost" } }, "_id companyName contactPerson city email mobile")
    .sort({ companyName: 1 })
    .lean();
}

/* -------------------------------------------------------------------------- */
/* Update Campaign Status                                                     */
/* -------------------------------------------------------------------------- */

export async function updateCampaignStatus(
  id: string,
  nextStatus: CampaignStatus,
  ctx: RequestContext,
  reason?: string,
) {
  if (
    !Types.ObjectId.isValid(id)
  ) {
    throw new Error(
      "Invalid campaign id",
    );
  }

  return withOptionalTransaction(
    async (session) => {
      const campaign =
        await Campaign.findById(
          id,
        ).session(
          session ?? null,
        );

      if (!campaign) {
        throw new Error(
          "Campaign not found",
        );
      }

      /* ----------------------- Same Status Check ------------------------- */

      if (
        campaign.status ===
        nextStatus
      ) {
        throw new Error(
          `Campaign is already ${nextStatus}`,
        );
      }

      /* ---------------------- Transition Check --------------------------- */

      if (
        !STATUS_TRANSITIONS[
          campaign.status
        ].includes(nextStatus)
      ) {
        throw new Error(
          `Invalid campaign status transition: ${campaign.status} → ${nextStatus}`,
        );
      }

      /* -------------------------------------------------------------------- */
      /* Approval Flow                                                        */
      /* -------------------------------------------------------------------- */

      if (
        nextStatus ===
        CampaignStatus.APPROVED
      ) {
        /*
         * Validate campaign sites first.
         */

        await validateSitesExist(
          campaign.siteIds.map(
            (id) => String(id),
          ),
          session ?? undefined,
        );
      }

      /* ------------------------- Update Status ---------------------------- */

      campaign.status =
        nextStatus;

      if (reason && reason.trim()) {
        campaign.rejectionReason = reason.trim();
      }

      await campaign.save({
        session,
      });

      return campaign;
    },
  );
}