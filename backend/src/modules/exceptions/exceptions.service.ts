import { Types } from 'mongoose';
import { Campaign } from '../campaigns/campaign.model.js';
import { Proof } from '../proofs/proof.model.js';
import { PurchaseOrder } from '../purchase-orders/purchase-order.model.js';
import { Invoice } from '../finance/models/invoice.model.js';
import { AuditResult } from '../audit/audit-result.model.js';
import { ComplianceAuditService } from '../audit/compliance.service.js';
import {
  assessProofLocation,
  formatRupees,
  isCampaignClosed,
  isCampaignDraft,
  isCampaignFinished,
  rupeesFromPaise,
  vendorPaidByPo,
} from '../audit/compliance-helpers.js';
import { ExceptionAcknowledgement } from './exception-acknowledgement.model.js';
import type {
  IExceptionItem,
  ExceptionFilters,
  ExceptionSeverity,
} from './exception.types.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const fmtDate = (d: Date) => new Date(d).toLocaleDateString('en-IN');

/** A started campaign gets this long to upload its first proof before it is flagged. */
const PROOF_GRACE_DAYS = 3;
/** Overdue client invoices / vendor bills older than this are HIGH severity. */
const LONG_OVERDUE_DAYS = 30;
/** Compliance checks are re-run when older than this (in case the scheduled job is off). */
const AUDIT_MAX_AGE_MS = 60 * 60 * 1000;

const AUDIT_CHECK_LABELS: Record<string, string> = {
  executed_on_time: 'Executed on time',
  deadlines_met: 'Task deadlines met',
  proofs_complete: 'Proof of display complete',
  payments_in_reconciled: 'Client payments reconciled',
  payments_out_reconciled: 'Vendor payments reconciled',
};

function severityScore(s: ExceptionSeverity): number {
  switch (s) {
    case 'HIGH':
      return 3;
    case 'MEDIUM':
      return 2;
    case 'LOW':
      return 1;
    default:
      return 0;
  }
}

const campaignLink = (cId: string) => `/campaigns?id=${encodeURIComponent(cId)}`;
const proofsLink = (cId?: string) => (cId ? `/proofs?campaignId=${encodeURIComponent(cId)}` : '/proofs');
const poLink = (poId: string) => `/purchase-orders?id=${encodeURIComponent(poId)}&step=3`;
const invoiceLink = (invoiceNumber: string) => `/finance/invoices?tab=sales&search=${encodeURIComponent(invoiceNumber)}`;

// In-memory cache for fast sidebar badge computation
let countCache: {
  totalUnresolved: number;
  highSeverityCount: number;
  byType: Record<string, number>;
  cachedAt: number;
} | null = null;

const CACHE_TTL_MS = 20_000; // 20s cache for fast nav badge

export class ExceptionsService {
  /**
   * Invalidate count cache whenever exceptions are acknowledged or refreshed.
   */
  static clearCache(): void {
    countCache = null;
  }

  /**
   * Fast cheap count computation for sidebar navigation badge.
   */
  static async getCountSummary(): Promise<{
    totalUnresolved: number;
    highSeverityCount: number;
    byType: Record<string, number>;
  }> {
    const now = Date.now();
    if (countCache && now - countCache.cachedAt < CACHE_TTL_MS) {
      return {
        totalUnresolved: countCache.totalUnresolved,
        highSeverityCount: countCache.highSeverityCount,
        byType: countCache.byType,
      };
    }

    const items = await this.gatherAllExceptions({ includeAcknowledged: false });
    const byType: Record<string, number> = {};
    let highCount = 0;

    for (const item of items) {
      byType[item.type] = (byType[item.type] || 0) + 1;
      if (item.severity === 'HIGH') {
        highCount++;
      }
    }

    countCache = {
      totalUnresolved: items.length,
      highSeverityCount: highCount,
      byType,
      cachedAt: now,
    };

    return {
      totalUnresolved: items.length,
      highSeverityCount: highCount,
      byType,
    };
  }

  /**
   * Acknowledge an exception to hide it from default view (never deleted).
   */
  static async acknowledge(
    exceptionKey: string,
    exceptionType: string,
    entityId: string,
    userId: string | Types.ObjectId,
    notes?: string,
  ): Promise<void> {
    const uId = typeof userId === 'string' ? new Types.ObjectId(userId) : userId;

    await ExceptionAcknowledgement.findOneAndUpdate(
      { exceptionKey },
      {
        $set: {
          exceptionType,
          entityId,
          acknowledgedBy: uId,
          acknowledgedAt: new Date(),
          notes: notes || undefined,
        },
      },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    );

    this.clearCache();
  }

  /**
   * Fetch sorted and filtered exceptions for Manager / Admin dashboard.
   */
  static async getExceptions(filters: ExceptionFilters = {}): Promise<IExceptionItem[]> {
    let items = await this.gatherAllExceptions(filters);

    // Filter by type
    if (filters.type && filters.type !== 'ALL') {
      items = items.filter((i) => i.type === filters.type);
    }

    // Filter by severity
    if (filters.severity) {
      items = items.filter((i) => i.severity === filters.severity);
    }

    // Filter by city
    if (filters.city?.trim()) {
      const cLower = filters.city.trim().toLowerCase();
      items = items.filter((i) => i.city?.toLowerCase().includes(cLower));
    }

    // Filter by campaignId
    if (filters.campaignId?.trim()) {
      items = items.filter((i) => i.campaignId === filters.campaignId?.trim());
    }

    // Search keyword
    if (filters.search?.trim()) {
      const term = filters.search.trim().toLowerCase();
      items = items.filter(
        (i) =>
          i.title.toLowerCase().includes(term) ||
          i.description.toLowerCase().includes(term) ||
          i.campaignName?.toLowerCase().includes(term) ||
          i.city?.toLowerCase().includes(term),
      );
    }

    // Date range filter
    if (filters.from) {
      const fromTime = new Date(filters.from).getTime();
      items = items.filter((i) => new Date(i.occurredAt).getTime() >= fromTime);
    }
    if (filters.to) {
      const toTime = new Date(filters.to).getTime();
      items = items.filter((i) => new Date(i.occurredAt).getTime() <= toTime);
    }

    // Sort by severity then age — the oldest unaddressed problem is usually the most expensive.
    items.sort((a, b) => {
      const sevDiff = severityScore(b.severity) - severityScore(a.severity);
      if (sevDiff !== 0) return sevDiff;
      return new Date(a.occurredAt).getTime() - new Date(b.occurredAt).getTime();
    });

    return items;
  }

  /**
   * Builds the list from live data every time (nothing is stored except acknowledgements),
   * so an item disappears as soon as the underlying problem is fixed.
   */
  private static async gatherAllExceptions(filters: ExceptionFilters = {}): Promise<IExceptionItem[]> {
    const now = new Date();
    const items: IExceptionItem[] = [];

    const acks = await ExceptionAcknowledgement.find({}).lean();
    const ackMap = new Map<string, { by: string; at: Date }>();
    for (const a of acks) {
      ackMap.set(a.exceptionKey, { by: String(a.acknowledgedBy), at: a.acknowledgedAt });
    }
    const ackFields = (key: string) => ({
      acknowledged: ackMap.has(key),
      acknowledgedBy: ackMap.get(key)?.by,
      acknowledgedAt: ackMap.get(key)?.at,
    });

    const allCampaigns = await Campaign.find({ deletedAt: null })
      .select('_id name campaignCode city status startDate endDate contractedValue')
      .lean();
    const campaignMap = new Map<string, any>();
    for (const c of allCampaigns) campaignMap.set(String(c._id), c);

    // Proofs are read once and used by the proof and GPS sections.
    const proofs = await Proof.find({ deletedAt: null })
      .select('_id campaignId status locationName rejectionReason reviewedAt capturedAt gps gpsAccuracy createdAt')
      .lean();
    const proofsByCampaign = new Map<string, any[]>();
    for (const p of proofs) {
      if (!p.campaignId) continue;
      const k = String(p.campaignId);
      if (!proofsByCampaign.has(k)) proofsByCampaign.set(k, []);
      proofsByCampaign.get(k)!.push(p);
    }

    // ── 1. Missing or rejected proof of display ─────────────────────────────
    try {
      // 1A: rejected proofs, unless the campaign has since got an approved one
      for (const p of proofs) {
        if (p.status !== 'Rejected') continue;
        const cId = p.campaignId ? String(p.campaignId) : undefined;
        const siblings = cId ? proofsByCampaign.get(cId) ?? [] : [];
        if (siblings.some((s) => s.status === 'Approved' || s.status === 'Complete')) continue;

        const pId = String(p._id);
        const key = `proof_rejected:${pId}`;
        const cmp = cId ? campaignMap.get(cId) : undefined;
        items.push({
          id: key,
          type: 'missing_or_rejected_proof',
          severity: 'HIGH',
          title: `Proof Rejected: ${p.locationName || cmp?.name || 'Proof photo'}`,
          description: p.rejectionReason
            ? `Rejected: "${p.rejectionReason}". A new photo is needed.`
            : 'Proof photo was rejected in review. A new photo is needed.',
          source: 'Proof of Display',
          entityType: 'proof',
          entityId: pId,
          campaignId: cId,
          campaignName: cmp?.name,
          city: cmp?.city,
          occurredAt: p.reviewedAt || (p as any).createdAt || p.capturedAt || now,
          ...ackFields(key),
          link: proofsLink(cId),
          metadata: { locationName: p.locationName, rejectionReason: p.rejectionReason },
        });
      }

      // 1B: campaigns underway for a few days with no proof at all
      for (const c of allCampaigns) {
        if (isCampaignDraft(c.status) || isCampaignClosed(c.status) || !c.startDate) continue;
        const dueFrom = new Date(new Date(c.startDate).getTime() + PROOF_GRACE_DAYS * DAY_MS);
        if (dueFrom > now) continue;
        const cId = String(c._id);
        if ((proofsByCampaign.get(cId) ?? []).length > 0) continue;

        const key = `campaign_no_proof:${cId}`;
        items.push({
          id: key,
          type: 'missing_or_rejected_proof',
          severity: 'HIGH',
          title: `No Proof Uploaded: ${c.name}`,
          description: `Campaign started on ${fmtDate(c.startDate)} (status "${c.status}") but no proof of display has been uploaded.`,
          source: 'Proof of Display',
          entityType: 'campaign',
          entityId: cId,
          campaignId: cId,
          campaignName: c.name,
          city: c.city,
          occurredAt: dueFrom,
          ...ackFields(key),
          link: proofsLink(cId),
          metadata: { campaignCode: c.campaignCode, startDate: c.startDate, status: c.status },
        });
      }
    } catch (err) {
      console.error('[ExceptionsService] Error gathering proof exceptions:', err);
    }

    // ── 2. Campaigns past their end date without being closed ──────────────
    try {
      for (const c of allCampaigns) {
        if (!c.endDate) continue;
        if (isCampaignFinished(c.status) || isCampaignClosed(c.status)) continue;
        if (new Date(c.endDate) >= now) continue;

        const cId = String(c._id);
        const key = `campaign_past_deadline:${cId}`;
        items.push({
          id: key,
          type: 'campaign_past_deadline',
          severity: isCampaignDraft(c.status) ? 'MEDIUM' : 'HIGH',
          title: `Campaign Overdue: ${c.name}`,
          description: isCampaignDraft(c.status)
            ? `Still a draft, but its end date (${fmtDate(c.endDate)}) has passed. Update the dates or cancel it.`
            : `Ended on ${fmtDate(c.endDate)} but status is still "${c.status}". Close it or extend the dates.`,
          source: 'Campaign Schedule',
          entityType: 'campaign',
          entityId: cId,
          campaignId: cId,
          campaignName: c.name,
          city: c.city,
          occurredAt: c.endDate,
          ...ackFields(key),
          link: campaignLink(cId),
          metadata: { campaignCode: c.campaignCode, status: c.status, endDate: c.endDate },
        });
      }
    } catch (err) {
      console.error('[ExceptionsService] Error gathering overdue campaign exceptions:', err);
    }

    // ── 3. Proof photo location problems (GPS) ─────────────────────────────
    try {
      for (const p of proofs) {
        if (p.status === 'Rejected') continue; // already listed as a rejected proof
        const cId = p.campaignId ? String(p.campaignId) : undefined;
        const cmp = cId ? campaignMap.get(cId) : undefined;
        const problem = assessProofLocation(p, cmp?.city);
        if (!problem) continue;

        const pId = String(p._id);
        const key = `proof_gps_${problem.kind}:${pId}`;
        const titles = {
          no_gps: 'No GPS on Proof',
          imprecise: 'Imprecise Proof Location',
          city_mismatch: 'Proof Taken Outside Campaign City',
        } as const;
        items.push({
          id: key,
          type: 'gps_mismatch',
          severity: problem.kind === 'city_mismatch' ? 'HIGH' : problem.kind === 'imprecise' ? 'MEDIUM' : 'LOW',
          title: `${titles[problem.kind]}: ${cmp?.name || p.locationName || 'Proof photo'}`,
          description: problem.message,
          source: 'Proof Location',
          entityType: 'proof',
          entityId: pId,
          campaignId: cId,
          campaignName: cmp?.name,
          city: cmp?.city,
          occurredAt: p.capturedAt || (p as any).createdAt || now,
          ...ackFields(key),
          link: proofsLink(cId),
          metadata: {
            problem: problem.kind,
            locationName: p.locationName,
            gps: p.gps,
            gpsAccuracy: p.gpsAccuracy,
            campaignCity: cmp?.city,
          },
        });
      }
    } catch (err) {
      console.error('[ExceptionsService] Error gathering GPS exceptions:', err);
    }

    // ── 4. Failed compliance checks (Audit → Campaign Compliance Checks) ────
    try {
      await ComplianceAuditService.refreshIfStale(AUDIT_MAX_AGE_MS);
      const overdueCampaignIds = new Set(
        items.filter((i) => i.type === 'campaign_past_deadline').map((i) => i.campaignId),
      );
      const failed = await AuditResult.find({ passed: false, checkType: { $ne: 'gps_match' } })
        .sort({ checkedAt: -1 })
        .lean();

      for (const audit of failed) {
        const cId = String(audit.campaignId);
        const cmp = campaignMap.get(cId);
        if (!cmp) continue; // campaign deleted since the check ran
        // "Past end date, not closed" is already listed under Campaigns Past Deadline.
        if (audit.checkType === 'executed_on_time' && overdueCampaignIds.has(cId)) continue;

        const key = `audit_${audit.checkType}:${cId}`;
        const label = AUDIT_CHECK_LABELS[audit.checkType] || audit.checkType.replace(/_/g, ' ');
        items.push({
          id: key,
          type: 'failed_audit_check',
          severity: 'MEDIUM',
          title: `Failed Check — ${label}: ${cmp.name}`,
          description: audit.details?.summary || 'Compliance check failed.',
          source: 'Compliance Check',
          entityType: 'audit_result',
          entityId: String(audit._id),
          campaignId: cId,
          campaignName: cmp.name,
          city: cmp.city,
          occurredAt: audit.checkedAt || (audit as any).createdAt || now,
          ...ackFields(key),
          link: `/audit?tab=compliance&campaignId=${encodeURIComponent(cId)}`,
          metadata: { checkType: audit.checkType, details: audit.details },
        });
      }
    } catch (err) {
      console.error('[ExceptionsService] Error gathering failed compliance checks:', err);
    }

    // ── 5. Vendor payments outstanding / overpaid ───────────────────────────
    // A Purchase Invoice (vendor bill) is owed once received; a PO is owed once its campaign ended.
    try {
      const pos = await PurchaseOrder.find({ deletedAt: null, status: { $nin: ['Draft', 'Cancelled'] } })
        .select('_id poNumber purchaseInvoiceNumber purchaseInvoiceDate convertedAt documentType campaignId vendorName totalAmount poDate createdAt')
        .lean();
      const paidMap = await vendorPaidByPo(pos.map((p) => p._id));

      for (const po of pos) {
        const poId = String(po._id);
        const total = po.totalAmount || 0;
        const paid = paidMap.get(poId) || 0;
        const balance = total - paid;
        const cId = po.campaignId ? String(po.campaignId) : undefined;
        const cmp = cId ? campaignMap.get(cId) : undefined;
        const isPI = po.documentType === 'purchase_invoice';
        const docNo = (isPI && po.purchaseInvoiceNumber) || po.poNumber;
        const docLabel = isPI ? 'Purchase Invoice' : 'PO';
        const vendor = po.vendorName ? ` to ${po.vendorName}` : '';

        if (paid > total + 0.5) {
          const key = `po_overpaid:${poId}`;
          items.push({
            id: key,
            type: 'vendor_payment_outstanding',
            severity: 'HIGH',
            title: `Vendor Overpaid: ${docNo}`,
            description: `${formatRupees(paid)} paid${vendor} against a ${docLabel} total of ${formatRupees(total)} (${formatRupees(paid - total)} extra).`,
            source: 'Vendor Payments',
            entityType: 'purchase_order',
            entityId: poId,
            campaignId: cId,
            campaignName: cmp?.name,
            city: cmp?.city,
            amount: paid - total,
            occurredAt: po.poDate || (po as any).createdAt || now,
            ...ackFields(key),
            link: poLink(poId),
            metadata: { docNo, total, paid },
          });
          continue;
        }

        if (balance <= 0.5) continue;
        const campaignEnded = cmp?.endDate ? new Date(cmp.endDate) < now : false;
        if (!isPI && !campaignEnded) continue;

        const owedSince = isPI
          ? po.purchaseInvoiceDate || po.convertedAt || po.poDate || (po as any).createdAt
          : cmp.endDate;
        const daysOwed = owedSince ? Math.floor((now.getTime() - new Date(owedSince).getTime()) / DAY_MS) : 0;
        const key = `vendor_outstanding:${poId}`;
        items.push({
          id: key,
          type: 'vendor_payment_outstanding',
          severity: daysOwed > LONG_OVERDUE_DAYS ? 'HIGH' : 'MEDIUM',
          title: `Vendor Payment Due: ${docNo}`,
          description: isPI
            ? `${formatRupees(balance)} of ${formatRupees(total)} still unpaid${vendor} on this vendor bill (${daysOwed} days).`
            : `Campaign ended on ${fmtDate(cmp.endDate)}; ${formatRupees(balance)} of ${formatRupees(total)} still unpaid${vendor}.`,
          source: 'Vendor Payments',
          entityType: 'purchase_order',
          entityId: poId,
          campaignId: cId,
          campaignName: cmp?.name,
          city: cmp?.city,
          amount: balance,
          occurredAt: owedSince || now,
          ...ackFields(key),
          link: poLink(poId),
          metadata: { docNo, documentType: po.documentType, total, paid, balance },
        });
      }
    } catch (err) {
      console.error('[ExceptionsService] Error gathering vendor payment exceptions:', err);
    }

    // ── 6. Client payments outstanding ──────────────────────────────────────
    try {
      // 6A: sales invoices past their due date with money still owed
      const overdueInvoices = await Invoice.find({
        type: 'sales_invoice',
        deletedAt: null,
        status: { $nin: ['Draft', 'Cancelled', 'Paid'] },
        balanceAmount: { $gt: 0 },
        dueDate: { $lt: now },
      })
        .select('_id invoiceNumber partyName campaignId totalAmount balanceAmount dueDate')
        .lean();

      for (const inv of overdueInvoices) {
        const invId = String(inv._id);
        const cId = inv.campaignId ? String(inv.campaignId) : undefined;
        const cmp = cId ? campaignMap.get(cId) : undefined;
        const daysOverdue = Math.floor((now.getTime() - new Date(inv.dueDate).getTime()) / DAY_MS);
        const balance = rupeesFromPaise(inv.balanceAmount);
        const key = `invoice_overdue:${invId}`;
        items.push({
          id: key,
          type: 'client_payment_outstanding',
          severity: daysOverdue > LONG_OVERDUE_DAYS ? 'HIGH' : 'MEDIUM',
          title: `Client Payment Overdue: ${inv.invoiceNumber}`,
          description: `${formatRupees(balance)} of ${formatRupees(rupeesFromPaise(inv.totalAmount))} unpaid by ${inv.partyName || 'the client'}; due ${fmtDate(inv.dueDate)} (${daysOverdue} days ago).`,
          source: 'Client Invoices',
          entityType: 'invoice',
          entityId: invId,
          campaignId: cId,
          campaignName: cmp?.name,
          city: cmp?.city,
          amount: balance,
          occurredAt: inv.dueDate,
          ...ackFields(key),
          link: invoiceLink(inv.invoiceNumber),
          metadata: { invoiceNumber: inv.invoiceNumber, partyName: inv.partyName, daysOverdue },
        });
      }

      // 6B: finished campaigns with a contract value but no sales invoice linked
      const invoicedCampaignIds = new Set(
        (
          await Invoice.distinct('campaignId', {
            type: 'sales_invoice',
            deletedAt: null,
            status: { $ne: 'Cancelled' },
            campaignId: { $ne: null },
          })
        ).map(String),
      );
      for (const c of allCampaigns) {
        if (!isCampaignFinished(c.status) || !(c.contractedValue > 0)) continue;
        const cId = String(c._id);
        if (invoicedCampaignIds.has(cId)) continue;

        const key = `campaign_not_invoiced:${cId}`;
        const value = rupeesFromPaise(c.contractedValue);
        items.push({
          id: key,
          type: 'client_payment_outstanding',
          severity: 'MEDIUM',
          title: `Not Invoiced: ${c.name}`,
          description: `Campaign is ${c.status} with a contract value of ${formatRupees(value)}, but no sales invoice is linked to it.`,
          source: 'Client Invoices',
          entityType: 'campaign',
          entityId: cId,
          campaignId: cId,
          campaignName: c.name,
          city: c.city,
          amount: value,
          occurredAt: c.endDate || now,
          ...ackFields(key),
          link: campaignLink(cId),
          metadata: { contractedValue: value, campaignCode: c.campaignCode },
        });
      }
    } catch (err) {
      console.error('[ExceptionsService] Error gathering client payment exceptions:', err);
    }

    if (!filters.includeAcknowledged) {
      return items.filter((i) => !i.acknowledged);
    }
    return items;
  }
}
