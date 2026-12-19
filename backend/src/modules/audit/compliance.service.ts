import { Types } from 'mongoose';
import { Campaign } from '../campaigns/campaign.model.js';
import { Task } from '../tasks/task.model.js';
import { PurchaseOrder } from '../purchase-orders/purchase-order.model.js';
import { Proof } from '../proofs/proof.model.js';
import { Invoice } from '../finance/models/invoice.model.js';
import {
  AuditResult,
  IAuditResult,
  ComplianceCheckType,
} from './audit-result.model.js';
import {
  AUDITABLE_CAMPAIGN_STATUSES,
  assessProofLocation,
  formatRupees,
  isCampaignClosed,
  isCampaignDraft,
  isCampaignFinished,
  rupeesFromPaise,
  vendorPaidByPo,
} from './compliance-helpers.js';
import { NotFoundError } from '../../core/errors/index.js';

const DAY_MS = 24 * 60 * 60 * 1000;

const fmtDate = (d: Date) => new Date(d).toLocaleDateString('en-IN');

export interface CheckExecutionResult {
  checkType: ComplianceCheckType;
  passed: boolean;
  details: {
    summary: string;
    message?: string;
    failingItems?: Array<{ id: string; name?: string; reason?: string }>;
    metadata?: Record<string, unknown>;
  };
}

/** Campaign that hasn't started, is a draft, or was stopped: most checks don't apply yet. */
function notUnderway(campaign: any, now = new Date()): boolean {
  return (
    isCampaignDraft(campaign.status) ||
    isCampaignClosed(campaign.status) ||
    (campaign.startDate && new Date(campaign.startDate).getTime() > now.getTime())
  );
}

export class ComplianceAuditService {
  /**
   * Run all 6 automated compliance checks for a single campaign.
   */
  static async runForCampaign(campaignId: string | Types.ObjectId): Promise<IAuditResult[]> {
    const cId = typeof campaignId === 'string' ? new Types.ObjectId(campaignId) : campaignId;
    const campaign = await Campaign.findOne({ _id: cId, deletedAt: null });
    if (!campaign) {
      throw new NotFoundError('Campaign not found');
    }

    const checkResults: CheckExecutionResult[] = await Promise.all([
      this.checkExecutedOnTime(campaign),
      this.checkDeadlinesMet(campaign),
      this.checkProofsComplete(campaign),
      this.checkGpsMatch(campaign),
      this.checkPaymentsInReconciled(campaign),
      this.checkPaymentsOutReconciled(campaign),
    ]);

    const savedRecords: IAuditResult[] = [];
    const now = new Date();

    for (const res of checkResults) {
      // Upsert compliance check result so each campaign has latest status per checkType
      const updated = await AuditResult.findOneAndUpdate(
        { campaignId: cId, checkType: res.checkType },
        {
          $set: {
            passed: res.passed,
            details: res.details,
            checkedAt: now,
          },
        },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
      );
      if (updated) {
        savedRecords.push(updated);
      }
    }

    return savedRecords;
  }

  /**
   * Run compliance checks across all approved / running / finished campaigns.
   * Saved results of campaigns that left that set (deleted, drafted, cancelled) are removed,
   * so they no longer show as failing.
   */
  static async runAllCampaigns(): Promise<{ totalCampaignsAudited: number; totalChecksRun: number; failingChecksCount: number }> {
    const campaigns = await Campaign.find({
      deletedAt: null,
      status: { $in: AUDITABLE_CAMPAIGN_STATUSES as any[] },
    }).select('_id');

    let totalChecksRun = 0;
    let failingChecksCount = 0;

    for (const c of campaigns) {
      try {
        const results = await this.runForCampaign(c._id);
        totalChecksRun += results.length;
        failingChecksCount += results.filter((r) => !r.passed).length;
      } catch (err) {
        console.error(`[compliance] check failed for campaign ${String(c._id)}:`, err);
      }
    }

    await AuditResult.deleteMany({ campaignId: { $nin: campaigns.map((c) => c._id) } });
    lastFullRunAt = Date.now();

    return {
      totalCampaignsAudited: campaigns.length,
      totalChecksRun,
      failingChecksCount,
    };
  }

  /**
   * Re-runs all checks when the last full run is older than `maxAgeMs` (or never ran in this
   * process). Used by the Exceptions page so it never shows stale results when the scheduled
   * job is off. Runs at most one at a time.
   */
  static async refreshIfStale(maxAgeMs: number): Promise<void> {
    if (Date.now() - lastFullRunAt < maxAgeMs) return;
    if (!refreshing) {
      refreshing = this.runAllCampaigns()
        .then(() => undefined)
        .catch((err) => console.error('[compliance] refresh failed:', err))
        .finally(() => {
          refreshing = null;
        });
    }
    await refreshing;
  }

  /**
   * Fetch current compliance check audit records for a campaign.
   */
  static async getCampaignAudit(campaignId: string | Types.ObjectId): Promise<IAuditResult[]> {
    const cId = typeof campaignId === 'string' ? new Types.ObjectId(campaignId) : campaignId;
    let results: IAuditResult[] = await AuditResult.find({ campaignId: cId }).sort({ checkType: 1 });

    // Never audited, or results older than an hour: run checks now.
    const oldest = results.reduce((min, r) => Math.min(min, new Date(r.checkedAt).getTime()), Infinity);
    if (results.length === 0 || Date.now() - oldest > 60 * 60 * 1000) {
      results = await this.runForCampaign(cId);
    }

    return results;
  }

  /* --------------------------------------------------------------------------
     1. Executed on time
     Passes when: the campaign is finished by its end date. The finish time is when its
     proof of work was saved (powUpdatedAt).
     -------------------------------------------------------------------------- */
  private static async checkExecutedOnTime(campaign: any): Promise<CheckExecutionResult> {
    const now = new Date();
    const endDate = new Date(campaign.endDate);
    const startDate = new Date(campaign.startDate);
    const range = `${fmtDate(startDate)} to ${fmtDate(endDate)}`;

    if (isCampaignFinished(campaign.status)) {
      const finishedAt = campaign.powUpdatedAt ? new Date(campaign.powUpdatedAt) : null;
      if (finishedAt && finishedAt.getTime() > endDate.getTime() + DAY_MS) {
        return {
          checkType: 'executed_on_time',
          passed: false,
          details: {
            summary: `Finished late: proof of work saved on ${fmtDate(finishedAt)}, after the end date (${fmtDate(endDate)}).`,
            metadata: { startDate, endDate, finishedAt },
          },
        };
      }
      return {
        checkType: 'executed_on_time',
        passed: true,
        details: {
          summary: finishedAt
            ? `Finished on schedule (${range}); proof of work saved on ${fmtDate(finishedAt)}.`
            : `Marked ${campaign.status} (${range}); finish date not recorded.`,
          metadata: { startDate, endDate, finishedAt },
        },
      };
    }

    if (!isCampaignClosed(campaign.status) && now.getTime() > endDate.getTime()) {
      return {
        checkType: 'executed_on_time',
        passed: false,
        details: {
          summary: `Past the end date (${fmtDate(endDate)}) but status is still "${campaign.status}".`,
          metadata: { startDate, endDate, status: campaign.status },
        },
      };
    }

    return {
      checkType: 'executed_on_time',
      passed: true,
      details: {
        summary: `Within its scheduled dates (${range}).`,
        metadata: { startDate, endDate, status: campaign.status },
      },
    };
  }

  /* --------------------------------------------------------------------------
     2. Deadlines met
     Passes when: all operational tasks of the campaign were finished by their deadline.
     -------------------------------------------------------------------------- */
  private static async checkDeadlinesMet(campaign: any): Promise<CheckExecutionResult> {
    const tasks = await Task.find({ campaignId: campaign._id, deletedAt: null });

    if (tasks.length === 0) {
      return {
        checkType: 'deadlines_met',
        passed: true,
        details: {
          summary: 'No operational tasks recorded for this campaign.',
          metadata: { taskCount: 0, notApplicable: true, reason: 'No operational tasks recorded' },
        },
      };
    }

    const now = new Date();
    const failingTasks: Array<{ id: string; name: string; reason: string }> = [];

    for (const t of tasks) {
      const deadline = new Date(t.deadline);
      if (t.status === 'Completed') {
        const completedAt = t.completedAt ? new Date(t.completedAt) : new Date(t.updatedAt);
        if (completedAt.getTime() > deadline.getTime()) {
          failingTasks.push({
            id: String(t._id),
            name: t.title,
            reason: `Completed late on ${fmtDate(completedAt)} (deadline ${fmtDate(deadline)})`,
          });
        }
      } else if (now.getTime() > deadline.getTime()) {
        failingTasks.push({
          id: String(t._id),
          name: t.title,
          reason: `Overdue, still ${t.status} (deadline ${fmtDate(deadline)})`,
        });
      }
    }

    if (failingTasks.length > 0) {
      return {
        checkType: 'deadlines_met',
        passed: false,
        details: {
          summary: `${failingTasks.length} of ${tasks.length} tasks missed their deadline: ${failingTasks.map((f) => f.name).join(', ')}`,
          failingItems: failingTasks,
          metadata: { totalTasks: tasks.length, overdueCount: failingTasks.length },
        },
      };
    }

    return {
      checkType: 'deadlines_met',
      passed: true,
      details: {
        summary: `All ${tasks.length} tasks met their deadlines.`,
        metadata: { totalTasks: tasks.length },
      },
    };
  }

  /* --------------------------------------------------------------------------
     3. Proofs complete
     Passes when: a running / finished campaign has at least one approved proof of display.
     -------------------------------------------------------------------------- */
  private static async checkProofsComplete(campaign: any): Promise<CheckExecutionResult> {
    if (notUnderway(campaign)) {
      return {
        checkType: 'proofs_complete',
        passed: true,
        details: {
          summary: 'Campaign has not started yet, so no proof is due.',
          metadata: { notApplicable: true, reason: 'Campaign not underway' },
        },
      };
    }

    const proofs = await Proof.find({ campaignId: campaign._id, deletedAt: null })
      .select('status locationName')
      .lean();
    const approved = proofs.filter((p) => p.status === 'Approved' || p.status === 'Complete');
    const pending = proofs.filter((p) => !p.status || p.status === 'Pending');
    const rejected = proofs.filter((p) => p.status === 'Rejected');

    if (approved.length > 0) {
      return {
        checkType: 'proofs_complete',
        passed: true,
        details: {
          summary: `${approved.length} approved proof photo${approved.length === 1 ? '' : 's'} on record.`,
          metadata: { approved: approved.length, pending: pending.length, rejected: rejected.length },
        },
      };
    }

    const summary =
      proofs.length === 0
        ? 'No proof of display uploaded yet.'
        : pending.length > 0
          ? `${pending.length} proof photo${pending.length === 1 ? ' is' : 's are'} waiting for review; none approved yet.`
          : `All ${rejected.length} proof photo${rejected.length === 1 ? ' was' : 's were'} rejected; a new upload is needed.`;

    return {
      checkType: 'proofs_complete',
      passed: false,
      details: {
        summary,
        failingItems: rejected.map((p) => ({ id: String(p._id), name: p.locationName || 'Proof photo', reason: 'Rejected' })),
        metadata: { approved: 0, pending: pending.length, rejected: rejected.length },
      },
    };
  }

  /* --------------------------------------------------------------------------
     4. GPS match
     Passes when: every (not rejected) proof photo has a real GPS fix, good accuracy, and was
     taken in the campaign's city. Sites have no stored coordinates, so this is the closest
     check the data allows.
     -------------------------------------------------------------------------- */
  private static async checkGpsMatch(campaign: any): Promise<CheckExecutionResult> {
    const proofs = await Proof.find({ campaignId: campaign._id, deletedAt: null, status: { $ne: 'Rejected' } })
      .select('gps gpsAccuracy locationName')
      .lean();

    if (proofs.length === 0) {
      return {
        checkType: 'gps_match',
        passed: true,
        details: {
          summary: 'No proof photos to check yet.',
          metadata: { proofCount: 0, notApplicable: true, reason: 'No proof photos' },
        },
      };
    }

    const failingItems: Array<{ id: string; name: string; reason: string }> = [];
    for (const p of proofs) {
      const problem = assessProofLocation(p, campaign.city);
      if (problem) {
        failingItems.push({ id: String(p._id), name: p.locationName || 'Proof photo', reason: problem.message });
      }
    }

    if (failingItems.length > 0) {
      return {
        checkType: 'gps_match',
        passed: false,
        details: {
          summary: `${failingItems.length} of ${proofs.length} proof photos have a location problem.`,
          failingItems,
          metadata: { proofCount: proofs.length, failing: failingItems.length },
        },
      };
    }

    return {
      checkType: 'gps_match',
      passed: true,
      details: {
        summary: `All ${proofs.length} proof photos have a GPS location in ${campaign.city}.`,
        metadata: { proofCount: proofs.length },
      },
    };
  }

  /* --------------------------------------------------------------------------
     5. Payments in reconciled
     Passes when: the campaign is invoiced and no client invoice is past its due date unpaid.
     -------------------------------------------------------------------------- */
  private static async checkPaymentsInReconciled(campaign: any): Promise<CheckExecutionResult> {
    const now = new Date();
    const invoices = await Invoice.find({
      campaignId: campaign._id,
      type: 'sales_invoice',
      deletedAt: null,
      status: { $nin: ['Draft', 'Cancelled'] },
    })
      .select('invoiceNumber totalAmount amountReceived balanceAmount dueDate')
      .lean();

    if (invoices.length === 0) {
      if (isCampaignFinished(campaign.status) && (campaign.contractedValue || 0) > 0) {
        return {
          checkType: 'payments_in_reconciled',
          passed: false,
          details: {
            summary: `Campaign is finished but no sales invoice is linked to it (contract ${formatRupees(rupeesFromPaise(campaign.contractedValue))}).`,
            metadata: { contractedValue: campaign.contractedValue, invoiceCount: 0 },
          },
        };
      }
      return {
        checkType: 'payments_in_reconciled',
        passed: true,
        details: {
          summary: 'Not invoiced yet.',
          metadata: { invoiceCount: 0, notApplicable: true, reason: 'No sales invoice yet' },
        },
      };
    }

    const invoiced = invoices.reduce((s, i) => s + (i.totalAmount || 0), 0);
    const received = invoices.reduce((s, i) => s + (i.amountReceived || 0), 0);
    const overdue = invoices.filter((i) => (i.balanceAmount || 0) > 0 && i.dueDate && new Date(i.dueDate) < now);

    if (overdue.length > 0) {
      return {
        checkType: 'payments_in_reconciled',
        passed: false,
        details: {
          summary: `${overdue.length} client invoice${overdue.length === 1 ? ' is' : 's are'} past due with ${formatRupees(rupeesFromPaise(overdue.reduce((s, i) => s + (i.balanceAmount || 0), 0)))} unpaid.`,
          failingItems: overdue.map((i) => ({
            id: String(i._id),
            name: i.invoiceNumber,
            reason: `${formatRupees(rupeesFromPaise(i.balanceAmount))} due since ${fmtDate(i.dueDate)}`,
          })),
          metadata: { invoiced, received, overdueCount: overdue.length },
        },
      };
    }

    return {
      checkType: 'payments_in_reconciled',
      passed: true,
      details: {
        summary: `Invoiced ${formatRupees(rupeesFromPaise(invoiced))}, received ${formatRupees(rupeesFromPaise(received))}; nothing past due.`,
        metadata: { invoiced, received, invoiceCount: invoices.length },
      },
    };
  }

  /* --------------------------------------------------------------------------
     6. Payments out reconciled
     Passes when: no vendor PO / Purchase Invoice is overpaid, and once the campaign is
     finished, every vendor balance is paid.
     -------------------------------------------------------------------------- */
  private static async checkPaymentsOutReconciled(campaign: any): Promise<CheckExecutionResult> {
    const pos = await PurchaseOrder.find({
      campaignId: campaign._id,
      deletedAt: null,
      status: { $nin: ['Draft', 'Cancelled'] },
    })
      .select('poNumber purchaseInvoiceNumber documentType totalAmount')
      .lean();

    if (pos.length === 0) {
      return {
        checkType: 'payments_out_reconciled',
        passed: true,
        details: {
          summary: 'No issued vendor purchase orders for this campaign.',
          metadata: { poCount: 0, notApplicable: true, reason: 'No issued vendor POs' },
        },
      };
    }

    const paidMap = await vendorPaidByPo(pos.map((p) => p._id));
    const finished = isCampaignFinished(campaign.status);
    const failingItems: Array<{ id: string; name: string; reason: string }> = [];
    let committed = 0;
    let paid = 0;

    for (const po of pos) {
      const total = po.totalAmount || 0;
      const paidAmt = paidMap.get(String(po._id)) || 0;
      committed += total;
      paid += paidAmt;
      const name = (po.documentType === 'purchase_invoice' && po.purchaseInvoiceNumber) || po.poNumber;
      if (paidAmt > total + 0.5) {
        failingItems.push({ id: String(po._id), name, reason: `Overpaid: ${formatRupees(paidAmt)} paid against ${formatRupees(total)}` });
      } else if (finished && total - paidAmt > 0.5) {
        failingItems.push({ id: String(po._id), name, reason: `${formatRupees(total - paidAmt)} still unpaid` });
      }
    }

    if (failingItems.length > 0) {
      return {
        checkType: 'payments_out_reconciled',
        passed: false,
        details: {
          summary: `${failingItems.length} vendor PO${failingItems.length === 1 ? '' : 's'} not settled: ${failingItems.map((f) => `${f.name} (${f.reason})`).join('; ')}`,
          failingItems,
          metadata: { poCount: pos.length, committed, paid },
        },
      };
    }

    return {
      checkType: 'payments_out_reconciled',
      passed: true,
      details: {
        summary: `${pos.length} vendor PO${pos.length === 1 ? '' : 's'}: committed ${formatRupees(committed)}, paid ${formatRupees(paid)}${finished ? '; fully settled' : ''}.`,
        metadata: { poCount: pos.length, committed, paid },
      },
    };
  }
}

let lastFullRunAt = 0;
let refreshing: Promise<void> | null = null;
