import type { AnyBulkWriteOperation, Types } from 'mongoose';

import type { RequestContext } from '../../core/context.js';
import { toObjectId } from '../../core/db/basePlugin.js';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../core/errors/index.js';
import { isAdminLike } from '../../core/rbac/permissions.js';
import { AuthUser } from '../../core/auth/auth-model.js';
import { Employee } from './employees.model.js';
import { Lead, type ILead, type LeadStatus } from '../leads/leads.model.js';
import { Quotation, type QuotationStatus } from '../quotations/quotations.model.js';
import Campaign, { CampaignStatus } from '../campaigns/campaign.model.js';
import { MarketingLead, MarketingTask } from '../marketing/marketing.model.js';

/**
 * WORK TRANSFER — hand one person's work to another before they leave or are
 * deleted, so nothing is orphaned and the new person can carry it on.
 *
 * What moves (from the source's login to the target's login):
 *  - CRM leads they hold (assignedTo / claimedBy). Open ones always; closed
 *    (Won / Lost / Rejected / Duplicate) only when asked, because moving a Won
 *    lead also moves the sales credit.
 *  - Their open quotations (Draft / Sent) — the creator becomes the target.
 *  - Campaigns they manage that are not finished.
 *  - Open marketing tasks and marketing leads.
 *  - Their direct reports (reporting manager → the target's employee record).
 * Nothing is deleted; every moved CRM lead gets a status-history line.
 */

const CLOSED_LEAD_STATUSES: LeadStatus[] = ['Won', 'Lost', 'Rejected', 'Duplicate', 'duplicate'];
const OPEN_QUOTATION_STATUSES: QuotationStatus[] = ['Draft', 'Sent'];
const FINISHED_CAMPAIGN_STATUSES: CampaignStatus[] = [
  CampaignStatus.COMPLETED,
  CampaignStatus.COMPLETE,
  CampaignStatus.CANCELLED,
  CampaignStatus.CAMPAIGN_END,
  CampaignStatus.REJECTED,
];
const CLOSED_TASK_STATUSES = ['Done', 'Cancelled'];
const CLOSED_MARKETING_LEAD_STAGES = ['Won', 'Lost'];

export interface WorkSummary {
  openLeads: number;
  closedLeads: number;
  openQuotations: number;
  activeCampaigns: number;
  openMarketingTasks: number;
  openMarketingLeads: number;
  directReports: number;
  /** Open work that would be orphaned if the person were deleted now. */
  totalOpen: number;
}

export interface TransferResult {
  toEmployeeId: string;
  toName: string;
  leads: number;
  quotations: number;
  campaigns: number;
  marketingTasks: number;
  marketingLeads: number;
  directReports: number;
}

function assertCanTransfer(ctx: RequestContext) {
  if (!isAdminLike(ctx.user.role) && ctx.user.role !== 'hr') {
    throw new ForbiddenError('Only Admin, HR or the General Manager can transfer work');
  }
}

function heldBy(userId: Types.ObjectId) {
  return { $or: [{ assignedTo: userId }, { claimedBy: userId }] };
}

/**
 * Who may receive someone's work (decided 2026-12-09): Admin, the General Manager,
 * or an employee of the SAME department (its manager or executives) — never another
 * department (Sales leads must not land with HR). The receiver must be active and
 * have an active CRM login, since leads and tasks belong to a login.
 */
export interface TransferTarget {
  id: string;
  fullName: string;
  designation: string;
  employeeCode: string;
  department: string | null;
  role: string;
}

async function eligibleTargets(source: {
  _id: Types.ObjectId;
  department?: string | null;
}): Promise<TransferTarget[]> {
  const candidates = await Employee.find({
    _id: { $ne: source._id },
    status: 'Active',
    deletedAt: null,
    userId: { $ne: null },
  }).select('fullName designation employeeCode department userId');
  if (!candidates.length) return [];

  const users = await AuthUser.find({
    _id: { $in: candidates.map((c) => c.userId).filter((v): v is Types.ObjectId => Boolean(v)) },
    deletedAt: null,
    status: 'Active',
  }).select('role');
  const roleByUser = new Map(users.map((u) => [String(u._id), u.role as string]));

  const sourceDept = source.department ?? null;
  return candidates
    .filter((c) => {
      const role = roleByUser.get(String(c.userId));
      if (!role) return false; // no active login
      if (isAdminLike(role)) return true;
      return Boolean(sourceDept) && c.department === sourceDept;
    })
    .map((c) => ({
      id: String(c._id),
      fullName: c.fullName,
      designation: c.designation ?? '',
      employeeCode: c.employeeCode,
      department: c.department ?? null,
      role: roleByUser.get(String(c.userId))!,
    }))
    .sort((a, b) => a.fullName.localeCompare(b.fullName));
}

async function loadEmployee(id: string) {
  const employee = await Employee.findOne({ _id: toObjectId(id), deletedAt: null });
  if (!employee) throw new NotFoundError('Employee not found');
  return employee;
}

export const workTransferService = {
  /** Counts of what this person currently holds. Works for employees without a login too. */
  async summary(id: string, ctx: RequestContext): Promise<WorkSummary> {
    assertCanTransfer(ctx);
    const employee = await loadEmployee(id);
    return summaryFor(employee._id as Types.ObjectId, employee.userId ?? null);
  },

  /** The people this employee's work may be handed to (see eligibleTargets). */
  async targets(id: string, ctx: RequestContext): Promise<TransferTarget[]> {
    assertCanTransfer(ctx);
    const employee = await loadEmployee(id);
    return eligibleTargets(employee);
  },

  async transfer(
    id: string,
    input: { toEmployeeId: string; includeClosedLeads?: boolean },
    ctx: RequestContext,
  ): Promise<TransferResult> {
    assertCanTransfer(ctx);
    if (!input.toEmployeeId) throw new ValidationError('Choose who the work goes to');
    if (String(input.toEmployeeId) === String(id)) {
      throw new ValidationError('Choose a different person to transfer the work to');
    }

    const source = await loadEmployee(id);
    const target = await loadEmployee(input.toEmployeeId);
    if (target.status !== 'Active') {
      throw new ConflictError(`${target.fullName} is not active. Transfer work to an active employee.`);
    }
    const allowed = await eligibleTargets(source);
    if (!allowed.some((t) => t.id === String(target._id))) {
      throw new ForbiddenError(
        `${source.fullName}'s work can only go to Admin, the General Manager, or someone in the ` +
          `${source.department ?? 'same'} department with an active login. ${target.fullName} is not one of them.`,
      );
    }
    const targetUser = target.userId
      ? await AuthUser.findOne({ _id: target.userId, deletedAt: null, status: 'Active' })
      : null;

    const sourceEmpId = source._id as Types.ObjectId;
    const targetEmpId = target._id as Types.ObjectId;
    const sourceUserId = source.userId ?? null;
    const actor = toObjectId(ctx.user.id);
    const now = new Date();

    const result: TransferResult = {
      toEmployeeId: String(targetEmpId),
      toName: target.fullName,
      leads: 0,
      quotations: 0,
      campaigns: 0,
      marketingTasks: 0,
      marketingLeads: 0,
      directReports: 0,
    };

    // Check before moving anything, so a refusal leaves everything as it was.
    if (sourceUserId && !targetUser) {
      const before = await summaryFor(sourceEmpId, sourceUserId);
      const loginWork = before.totalOpen - before.directReports + (input.includeClosedLeads ? before.closedLeads : 0);
      if (loginWork > 0) {
        throw new ConflictError(
          `${target.fullName} has no active CRM login, so they can't take over leads or tasks. Give them a login first, or pick someone else.`,
        );
      }
    }

    // Direct reports need only the employee record, not a login.
    const reports = await Employee.updateMany(
      { reportingManagerId: sourceEmpId, deletedAt: null, _id: { $ne: targetEmpId } },
      { $set: { reportingManagerId: targetEmpId, updatedBy: actor } },
    );
    result.directReports = reports.modifiedCount;
    // If the successor reported to the leaver, they now report to the leaver's manager.
    if (target.reportingManagerId && String(target.reportingManagerId) === String(sourceEmpId)) {
      target.reportingManagerId = source.reportingManagerId ?? null;
      target.updatedBy = actor;
      await target.save();
      result.directReports += 1;
    }

    if (sourceUserId && targetUser) {
      const targetUserId = targetUser._id as Types.ObjectId;

      // CRM leads — one history line each, and a fresh 24h SLA for untouched New leads
      const leadFilter: Record<string, unknown> = { ...heldBy(sourceUserId), deletedAt: null };
      if (!input.includeClosedLeads) leadFilter.status = { $nin: CLOSED_LEAD_STATUSES };
      const leads = await Lead.find(leadFilter).select('status assignedTo claimedBy firstResponseAt');
      const transfer = {
        fromUserId: sourceUserId,
        fromName: source.fullName,
        toUserId: targetUserId,
        toName: target.fullName,
        byUserId: actor,
        byName: ctx.user.name,
        at: now,
      };
      const ops: AnyBulkWriteOperation<ILead>[] = leads.map((lead) => {
        const set: Record<string, unknown> = { updatedBy: actor, transfer };
        if (lead.assignedTo && String(lead.assignedTo) === String(sourceUserId)) set.assignedTo = targetUserId;
        if (lead.claimedBy && String(lead.claimedBy) === String(sourceUserId)) set.claimedBy = targetUserId;
        if (lead.status === 'New' && !lead.firstResponseAt) {
          set.claimedAt = now;
          set.slaTimerEnd = new Date(now.getTime() + 24 * 60 * 60 * 1000);
        }
        return {
          updateOne: {
            filter: { _id: lead._id },
            update: {
              $set: set,
              $push: {
                statusHistory: {
                  from: lead.status,
                  to: lead.status,
                  changedBy: actor,
                  reason: `Lead transferred from ${source.fullName} to ${target.fullName}`,
                  changedAt: now,
                },
              },
            },
          },
        } as AnyBulkWriteOperation<ILead>;
      });
      if (ops.length) await Lead.bulkWrite(ops);
      result.leads = ops.length;

      const quotations = await Quotation.updateMany(
        { createdBy: sourceUserId, status: { $in: OPEN_QUOTATION_STATUSES }, deletedAt: null },
        { $set: { createdBy: targetUserId, updatedBy: actor } },
      );
      result.quotations = quotations.modifiedCount;

      const campaigns = await Campaign.updateMany(
        { assignedManager: sourceUserId, status: { $nin: FINISHED_CAMPAIGN_STATUSES }, deletedAt: null },
        { $set: { assignedManager: targetUserId } },
      );
      result.campaigns = campaigns.modifiedCount;

      const tasks = await MarketingTask.updateMany(
        { assignedTo: sourceUserId, status: { $nin: CLOSED_TASK_STATUSES }, deletedAt: null },
        { $set: { assignedTo: targetUserId } },
      );
      result.marketingTasks = tasks.modifiedCount;

      const mLeads = await MarketingLead.updateMany(
        { owner: sourceUserId, stage: { $nin: CLOSED_MARKETING_LEAD_STAGES }, deletedAt: null },
        { $set: { owner: targetUserId } },
      );
      result.marketingLeads = mLeads.modifiedCount;
    }

    return result;
  },
};

/** Shared with the delete guard in employees.service. */
export async function summaryFor(
  employeeId: Types.ObjectId,
  userId: Types.ObjectId | null,
): Promise<WorkSummary> {
  const directReports = await Employee.countDocuments({ reportingManagerId: employeeId, deletedAt: null });
  if (!userId) {
    return {
      openLeads: 0,
      closedLeads: 0,
      openQuotations: 0,
      activeCampaigns: 0,
      openMarketingTasks: 0,
      openMarketingLeads: 0,
      directReports,
      totalOpen: directReports,
    };
  }

  const [openLeads, closedLeads, openQuotations, activeCampaigns, openMarketingTasks, openMarketingLeads] =
    await Promise.all([
      Lead.countDocuments({ ...heldBy(userId), deletedAt: null, status: { $nin: CLOSED_LEAD_STATUSES } }),
      Lead.countDocuments({ ...heldBy(userId), deletedAt: null, status: { $in: CLOSED_LEAD_STATUSES } }),
      Quotation.countDocuments({ createdBy: userId, status: { $in: OPEN_QUOTATION_STATUSES }, deletedAt: null }),
      Campaign.countDocuments({ assignedManager: userId, status: { $nin: FINISHED_CAMPAIGN_STATUSES }, deletedAt: null }),
      MarketingTask.countDocuments({ assignedTo: userId, status: { $nin: CLOSED_TASK_STATUSES }, deletedAt: null }),
      MarketingLead.countDocuments({ owner: userId, stage: { $nin: CLOSED_MARKETING_LEAD_STAGES }, deletedAt: null }),
    ]);

  return {
    openLeads,
    closedLeads,
    openQuotations,
    activeCampaigns,
    openMarketingTasks,
    openMarketingLeads,
    directReports,
    totalOpen:
      openLeads + openQuotations + activeCampaigns + openMarketingTasks + openMarketingLeads + directReports,
  };
}
