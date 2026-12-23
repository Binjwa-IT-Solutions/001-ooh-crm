import { Types } from 'mongoose';
import { RequestContext } from '../../core/context.js';
import { ValidationError, NotFoundError } from '../../core/errors/index.js';
import { AuthUser } from '../../core/auth/auth-model.js';
import {
  MarketingDailyLog,
  MarketingTask,
  MarketingBudget,
  MarketingSpend,
  MarketingLead,
  type IMarketingDailyLog,
  type IMarketingTask,
  type IMarketingBudget,
  type IMarketingSpend,
  type IMarketingLead,
} from './marketing.model.js';
import { Lead, type LeadSource } from '../leads/leads.model.js';
import { Invoice } from '../finance/models/invoice.model.js';
import { ForbiddenError } from '../../core/errors/index.js';
import { marketingVisibleUserIds } from './marketing.access.js';
import { fileService } from '../../core/files/index.js';
import { roleHasPermission } from '../../core/rbac/permissions.js';

/** Throws unless this user may see / change work assigned to `assigneeId`. */
async function assertCanActOn(assigneeId: unknown, ctx: RequestContext): Promise<void> {
  const visible = await marketingVisibleUserIds(ctx);
  if (visible && !visible.includes(String(assigneeId))) {
    throw new ForbiddenError('This task belongs to someone outside your team');
  }
}

type UpdateTaskInput = {
  title?: string;
  description?: string;
  type?: string;
  assignedTo?: string;
  priority?: string;
  startDate?: string | null;
  dueDate?: string | null;
  estimatedHours?: number;
  actualHours?: number;
  isContent?: boolean;
  platform?: string;
  postUrl?: string;
  city?: string;
  status?: string;
  completionNote?: string;
};

/** Stored keys → fetchable URLs (signed URLs expire, so this runs at read time). */
async function withMediaUrls(media: IMarketingTask['media'] | undefined) {
  return Promise.all(
    (media ?? []).map(async (m) => ({
      _id: String(m._id),
      name: m.name,
      contentType: m.contentType,
      size: m.size,
      uploadedBy: m.uploadedBy ? String(m.uploadedBy) : null,
      uploadedAt: m.uploadedAt,
      url: await fileService.url(m.key),
    })),
  );
}

export class MarketingService {
  // ─── 1. DAILY LOGS ────────────────────────────────────────────────────────
  static async submitDailyLog(
    input: {
      date: Date;
      category: string;
      taskTitle: string;
      hoursSpent: number;
      description: string;
      outputLink?: string;
      statusAfterToday: string;
    },
    ctx: RequestContext
  ): Promise<IMarketingDailyLog> {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const logDate = new Date(input.date);
    logDate.setHours(0, 0, 0, 0);

    const diffDays = Math.floor((today.getTime() - logDate.getTime()) / (1000 * 60 * 60 * 24));
    const isBackdated = diffDays > 0;

    const log = await MarketingDailyLog.create({
      userId: new Types.ObjectId(ctx.user.id),
      date: input.date,
      category: input.category,
      taskTitle: input.taskTitle,
      hoursSpent: input.hoursSpent,
      description: input.description,
      outputLink: input.outputLink || undefined,
      statusAfterToday: input.statusAfterToday,
      isBackdated,
    });

    return log;
  }

  static async listDailyLogs(
    filters: { date?: string; userId?: string; category?: string },
    ctx: RequestContext
  ): Promise<any[]> {
    const query: Record<string, any> = { deletedAt: null };

    // Executives see only their own logs. Admin / General Manager see anyone's; a
    // Marketing Manager sees their own + their direct reports'. With no userId
    // filter everyone starts on their own logs.
    const visible = await marketingVisibleUserIds(ctx);
    if (filters.userId === 'all') {
      if (visible) query.userId = { $in: visible.map((id) => new Types.ObjectId(id)) };
    } else if (filters.userId && Types.ObjectId.isValid(filters.userId) && (!visible || visible.includes(filters.userId))) {
      query.userId = new Types.ObjectId(filters.userId);
    } else {
      query.userId = new Types.ObjectId(ctx.user.id);
    }

    if (filters.date) {
      const d = new Date(filters.date);
      const startOfDay = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0);
      const endOfDay = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59);
      query.date = { $gte: startOfDay, $lte: endOfDay };
    }

    if (filters.category) {
      query.category = filters.category;
    }

    return await MarketingDailyLog.find(query)
      .populate('userId', 'name email role')
      .sort({ createdAt: -1 })
      .lean();
  }

  static async getManagerDailySummary(dateStr: string, ctx: RequestContext): Promise<any> {
    const d = dateStr ? new Date(dateStr) : new Date();
    const startOfDay = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0);
    const endOfDay = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59);

    // A Marketing Manager's summary covers their own team only.
    const visible = await marketingVisibleUserIds(ctx);
    const logs = await MarketingDailyLog.find({
      date: { $gte: startOfDay, $lte: endOfDay },
      deletedAt: null,
      ...(visible ? { userId: { $in: visible.map((id) => new Types.ObjectId(id)) } } : {}),
    })
      .populate('userId', 'name email role')
      .lean();

    // Group logs by user
    const userMap: Record<string, { user: any; totalHours: number; logs: any[] }> = {};
    for (const log of logs) {
      const u: any = log.userId;
      if (!u) continue;
      const uid = String(u._id);
      if (!userMap[uid]) {
        userMap[uid] = { user: u, totalHours: 0, logs: [] };
      }
      userMap[uid].totalHours += log.hoursSpent;
      userMap[uid].logs.push(log);
    }

    return Object.values(userMap);
  }

  // ─── 2. TASKS & CONTENT ───────────────────────────────────────────────────
  static async createTask(
    input: {
      title: string;
      description?: string;
      type: string;
      assignedTo?: string;
      priority: string;
      startDate?: string;
      dueDate?: string;
      estimatedHours?: number;
      isContent?: boolean;
      platform?: string;
      postUrl?: string;
      city?: string;
    },
    ctx: RequestContext
  ): Promise<IMarketingTask> {
    // Executives create tasks for themselves; a Marketing Manager for their team.
    if (input.assignedTo && Types.ObjectId.isValid(input.assignedTo)) {
      await assertCanActOn(input.assignedTo, ctx);
    }
    const task = await MarketingTask.create({
      title: input.title,
      description: input.description,
      type: input.type,
      assignedTo: input.assignedTo && Types.ObjectId.isValid(input.assignedTo)
        ? new Types.ObjectId(input.assignedTo)
        : new Types.ObjectId(ctx.user.id),
      assignedBy: new Types.ObjectId(ctx.user.id),
      priority: input.priority,
      startDate: input.startDate ? new Date(input.startDate) : undefined,
      dueDate: input.dueDate ? new Date(input.dueDate) : undefined,
      estimatedHours: input.estimatedHours || 0,
      isContent: Boolean(input.isContent),
      platform: input.platform || undefined,
      postUrl: input.postUrl || undefined,
      city: input.city || 'Indore',
      status: 'To Do',
    });

    return task;
  }

  static async listTasks(
    filters: { status?: string; assignedTo?: string; isContent?: boolean },
    ctx: RequestContext
  ): Promise<any[]> {
    const query: Record<string, any> = { deletedAt: null };
    if (filters.status) query.status = filters.status;
    if (filters.isContent !== undefined) query.isContent = filters.isContent;

    // Executives see only tasks assigned to them; a Marketing Manager sees their
    // team's; admin / General Manager see all.
    const visible = await marketingVisibleUserIds(ctx);
    if (filters.assignedTo && Types.ObjectId.isValid(filters.assignedTo) && (!visible || visible.includes(filters.assignedTo))) {
      query.assignedTo = new Types.ObjectId(filters.assignedTo);
    } else if (visible) {
      query.assignedTo = visible.length === 1
        ? new Types.ObjectId(visible[0])
        : { $in: visible.map((id) => new Types.ObjectId(id)) };
    }

    const tasks = await MarketingTask.find(query)
      .populate('assignedTo', 'name email role designation')
      .populate('assignedBy', 'name email role designation')
      .sort({ priority: -1, createdAt: -1 })
      .lean();

    // Check aging/stale flag
    const now = new Date();
    return Promise.all(tasks.map(async (t) => {
      const isPastDue = t.dueDate && new Date(t.dueDate) < now && t.status !== 'Done';
      const isStale = t.status === 'In Progress' && (now.getTime() - new Date(t.updatedAt).getTime()) > (3 * 24 * 60 * 60 * 1000);
      return {
        ...t,
        media: await withMediaUrls(t.media),
        isPastDue: Boolean(isPastDue),
        staleAlert: Boolean(isStale),
      };
    }));
  }

  static async updateTaskStatus(
    taskId: string,
    newStatus: string,
    ctx: RequestContext
  ): Promise<IMarketingTask> {
    if (!Types.ObjectId.isValid(taskId)) throw new NotFoundError('Task not found');
    const task = await MarketingTask.findOne({ _id: new Types.ObjectId(taskId), deletedAt: null });
    if (!task) throw new NotFoundError('Task not found');
    await assertCanActOn(task.assignedTo, ctx);

    // WIP Limit Rule: Max 3 tasks can be 'In Progress' for any assignee
    if (newStatus === 'In Progress' && task.status !== 'In Progress') {
      const inProgressCount = await MarketingTask.countDocuments({
        assignedTo: task.assignedTo,
        status: 'In Progress',
        deletedAt: null,
      });

      if (inProgressCount >= 3) {
        throw new ValidationError(
          'WIP Limit Exceeded: This team member already has 3 tasks In Progress. Complete or put an existing task on hold first.'
        );
      }
    }

    // Carry forward check if due date passed
    if (task.dueDate && new Date(task.dueDate) < new Date() && newStatus !== 'Done') {
      task.carryForwardCount = (task.carryForwardCount || 0) + 1;
    }

    if (newStatus === 'Done' && task.status !== 'Done') {
      task.completedAt = new Date();
      task.completedBy = new Types.ObjectId(ctx.user.id);
    } else if (newStatus !== 'Done') {
      task.completedAt = null;
      task.completedBy = null;
    }
    task.status = newStatus;
    await task.save();
    return task;
  }

  /**
   * Edit a task's details. A Marketing Manager (or GM / admin) edits any task in
   * their scope — including who it's assigned to; anyone else only the tasks they
   * created themselves (and never reassigns them).
   */
  static async updateTask(taskId: string, input: UpdateTaskInput, ctx: RequestContext): Promise<IMarketingTask> {
    if (!Types.ObjectId.isValid(taskId)) throw new NotFoundError('Task not found');
    const task = await MarketingTask.findOne({ _id: new Types.ObjectId(taskId), deletedAt: null });
    if (!task) throw new NotFoundError('Task not found');
    await assertCanActOn(task.assignedTo, ctx);

    const isManager = roleHasPermission(ctx.user.role, 'marketing.manage');
    if (!isManager && String(task.assignedBy ?? '') !== ctx.user.id) {
      // The assignee may still record their own output on a task their manager gave them:
      // the live post / Drive link, hours worked and a completion note. Everything else stays with the manager.
      const OWN_OUTPUT_FIELDS = new Set(['postUrl', 'actualHours', 'completionNote']);
      const touched = Object.keys(input).filter((k) => input[k as keyof UpdateTaskInput] !== undefined);
      const isOwnOutputOnly = touched.length > 0 && touched.every((k) => OWN_OUTPUT_FIELDS.has(k));
      if (!isOwnOutputOnly || String(task.assignedTo) !== ctx.user.id) {
        throw new ForbiddenError('Only your manager can edit a task they assigned to you');
      }
    }

    if (input.assignedTo !== undefined && input.assignedTo !== String(task.assignedTo)) {
      if (!isManager) throw new ForbiddenError('Only a manager can reassign a task');
      if (!Types.ObjectId.isValid(input.assignedTo)) throw new ValidationError('Pick a valid team member');
      await assertCanActOn(input.assignedTo, ctx);
      task.assignedTo = new Types.ObjectId(input.assignedTo);
    }

    if (input.title !== undefined) task.title = input.title.trim();
    if (input.description !== undefined) task.description = input.description;
    if (input.type) task.type = input.type;
    if (input.priority) task.priority = input.priority;
    if (input.startDate !== undefined) task.startDate = input.startDate ? new Date(input.startDate) : undefined;
    if (input.dueDate !== undefined) task.dueDate = input.dueDate ? new Date(input.dueDate) : undefined;
    if (input.estimatedHours !== undefined) task.estimatedHours = input.estimatedHours;
    if (input.actualHours !== undefined) task.actualHours = input.actualHours;
    if (input.isContent !== undefined) task.isContent = input.isContent;
    if (input.platform !== undefined) task.platform = input.platform || undefined;
    if (input.postUrl !== undefined) task.postUrl = input.postUrl || undefined;
    if (input.city !== undefined) task.city = input.city || 'Indore';
    if (input.completionNote !== undefined) task.completionNote = input.completionNote;
    if (input.status && input.status !== task.status) {
      if (input.status === 'Done') {
        task.completedAt = new Date();
        task.completedBy = new Types.ObjectId(ctx.user.id);
      } else {
        task.completedAt = null;
        task.completedBy = null;
      }
      task.status = input.status;
    }

    await task.save();
    return task;
  }

  /** Attach finished work (images, videos, PDFs) — the assignee or anyone who manages them. */
  static async addTaskMedia(taskId: string, files: Express.Multer.File[], ctx: RequestContext) {
    if (!Types.ObjectId.isValid(taskId)) throw new NotFoundError('Task not found');
    if (!files.length) throw new ValidationError('Choose at least one file to upload');
    const task = await MarketingTask.findOne({ _id: new Types.ObjectId(taskId), deletedAt: null });
    if (!task) throw new NotFoundError('Task not found');
    await assertCanActOn(task.assignedTo, ctx);
    if (task.media.length + files.length > 20) throw new ValidationError('A task can hold at most 20 files');

    for (const file of files) {
      const stored = await fileService.save(file, { folder: 'marketing-tasks', ctx });
      task.media.push({
        key: stored.key,
        name: stored.originalName,
        contentType: stored.contentType,
        size: stored.size,
        uploadedBy: new Types.ObjectId(ctx.user.id),
        uploadedAt: new Date(),
      } as IMarketingTask['media'][number]);
    }
    await task.save();
    return { _id: String(task._id), media: await withMediaUrls(task.toObject().media) };
  }

  /** Remove one file: whoever uploaded it, or a manager. */
  static async removeTaskMedia(taskId: string, mediaId: string, ctx: RequestContext) {
    if (!Types.ObjectId.isValid(taskId) || !Types.ObjectId.isValid(mediaId)) throw new NotFoundError('File not found');
    const task = await MarketingTask.findOne({ _id: new Types.ObjectId(taskId), deletedAt: null });
    if (!task) throw new NotFoundError('Task not found');
    await assertCanActOn(task.assignedTo, ctx);
    const item = task.media.find((m) => String(m._id) === mediaId);
    if (!item) throw new NotFoundError('File not found');
    if (String(item.uploadedBy ?? '') !== ctx.user.id && !roleHasPermission(ctx.user.role, 'marketing.manage')) {
      throw new ForbiddenError('Only the person who uploaded this file or a manager can remove it');
    }
    task.media = task.media.filter((m) => String(m._id) !== mediaId);
    await task.save();
    await fileService.remove(item.key).catch(() => undefined);
    return { _id: String(task._id), media: await withMediaUrls(task.toObject().media) };
  }

  static async getTeamMembers(ctx: RequestContext): Promise<any[]> {
    // People tasks can be assigned to: the Marketing roles, plus admin / General
    // Manager and legacy "employee" marketing staff. Never Sales, Ops, Finance or HR.
    const excludedRoles = ['sales_agent', 'senior_sales_executive', 'sales_team_lead', 'sales_manager', 'ops', 'ops_manager', 'finance', 'hr'];
    // A Marketing Manager assigns within their own team; an executive only to self.
    const visible = await marketingVisibleUserIds(ctx);

    return await AuthUser.find({
      deletedAt: null,
      status: 'Active',
      role: { $nin: excludedRoles as any },
      ...(visible ? { _id: { $in: visible.map((id) => new Types.ObjectId(id)) } } : {}),
    })
      .select('name email role designation')
      .sort({ name: 1 })
      .lean();
  }

  // ─── 3. BUDGET & SPEND ────────────────────────────────────────────────────
  static async setBudget(input: { month: string; period: string; plannedAmount: number; notes?: string }, ctx: RequestContext): Promise<IMarketingBudget> {
    let budget = await MarketingBudget.findOne({ month: input.month, deletedAt: null });
    if (budget) {
      budget.period = input.period;
      budget.plannedAmount = input.plannedAmount;
      budget.notes = input.notes || '';
      budget.approvedBy = new Types.ObjectId(ctx.user.id);
      await budget.save();
    } else {
      budget = await MarketingBudget.create({
        month: input.month,
        period: input.period,
        plannedAmount: input.plannedAmount,
        notes: input.notes,
        approvedBy: new Types.ObjectId(ctx.user.id),
      });
    }
    return budget;
  }

  /** This month's budget, with who set it. Null when none has been set. */
  static async getBudget(month: string): Promise<IMarketingBudget | null> {
    return await MarketingBudget.findOne({ month, deletedAt: null })
      .populate('approvedBy', 'name role')
      .lean();
  }

  static async recordSpend(input: {
    date?: Date;
    campaignName: string;
    platform: string;
    city: string;
    amount: number;
    type: string;
    receiptUrl?: string;
    paymentStatus: string;
    notes?: string;
  }, ctx: RequestContext): Promise<IMarketingSpend> {
    return await MarketingSpend.create({
      ...input,
      date: input.date || new Date(),
      enteredBy: new Types.ObjectId(ctx.user.id),
    });
  }

  static async listSpends(monthPrefix?: string): Promise<any[]> {
    const query: Record<string, any> = { deletedAt: null };
    if (monthPrefix) {
      const [year, month] = monthPrefix.split('-').map(Number);
      const startOfMonth = new Date(year, month - 1, 1);
      const endOfMonth = new Date(year, month, 0, 23, 59, 59);
      query.date = { $gte: startOfMonth, $lte: endOfMonth };
    }
    return await MarketingSpend.find(query).sort({ date: -1 }).lean();
  }

  // ─── 4. LEADS & ROI ───────────────────────────────────────────────────────
  static async createLead(input: {
    companyName: string;
    contactPerson: string;
    designation?: string;
    phone: string;
    email?: string;
    city: string;
    sourcePlatform: string;
    serviceInterested?: string;
    notes?: string;
  }, ctx: RequestContext): Promise<IMarketingLead> {
    return await MarketingLead.create({
      ...input,
      stage: 'New',
      owner: new Types.ObjectId(ctx.user.id),
    });
  }

  static async listLeads(filters: {
    stage?: string;
    claimFilter?: string;
    platform?: string;
    page?: number;
    limit?: number;
  } = {}): Promise<{
    leads: any[];
    counts: { total: number; unclaimed: number; claimed: number; won: number; lost: number };
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const MARKETING_SOURCES: LeadSource[] = ['Instagram', 'Facebook', 'JustDial', 'Website', 'WhatsApp', 'Email', 'Referral'];

    // 1. Fetch live CRM leads, manual leads, and finance invoices concurrently
    const [crmLeads, manualDocs, financeInvoices] = await Promise.all([
      (Lead as any).find({
        deletedAt: null,
        source: { $in: MARKETING_SOURCES },
      })
        .populate('claimedBy', 'name email role')
        .sort({ createdAt: -1 })
        .lean(),
      MarketingLead.find({ deletedAt: null }).sort({ createdAt: -1 }).lean(),
      (Invoice as any).find({ isDeleted: false }).sort({ createdAt: -1 }).lean(),
    ]);

    const cleanPhone = (phone?: string) => (phone || '').replace(/\D/g, '').slice(-10);

    const matchInvoiceForLead = (mobile?: string, company?: string) => {
      const pDigits = cleanPhone(mobile);
      const cLower = (company || '').trim().toLowerCase();
      if (!pDigits && !cLower) return undefined;

      return financeInvoices.find((inv: any) => {
        const invPhone = cleanPhone(inv.contactMobile);
        if (pDigits && invPhone && pDigits === invPhone) return true;
        const invParty = (inv.partyName || '').trim().toLowerCase();
        if (cLower && invParty && (cLower === invParty || cLower.includes(invParty) || invParty.includes(cLower))) {
          return true;
        }
        return false;
      });
    };

    const mappedCrmLeads = crmLeads.map((l: any) => {
      const isClaimed = Boolean(l.claimedBy);
      const claimedByName = l.claimedBy?.name || undefined;

      let stage = 'New';
      if (l.status === 'Won') stage = 'Won';
      else if (l.status === 'Lost' || l.status === 'Rejected') stage = 'Lost';
      else if (l.status === 'Proposal Sent') stage = 'Proposal Sent';
      else if (l.status === 'Negotiation') stage = 'Negotiation';
      else if (l.status === 'Qualified' || l.status === 'Interested') stage = 'Meeting Done';
      else if (l.status === 'Contacted') stage = 'Contacted';
      else stage = 'New';

      const dealValueRupees = l.qualification?.budget ? Math.round(Number(l.qualification.budget) / 100) : 0;

      const matchedInvoice = matchInvoiceForLead(l.mobile, l.companyName);
      const invoiceNumber = matchedInvoice ? matchedInvoice.invoiceNumber : undefined;
      const invoiceAmount = matchedInvoice ? Math.round(Number(matchedInvoice.totalAmount || 0) / 100) : undefined;
      const taxableAmount = matchedInvoice ? Math.round(Number(matchedInvoice.taxableAmount || matchedInvoice.subtotal || 0) / 100) : undefined;
      const amountReceived = matchedInvoice ? Math.round(Number(matchedInvoice.amountReceived || 0) / 100) : undefined;
      const invoiceStatus = matchedInvoice ? matchedInvoice.status : undefined;
      const invoiceId = matchedInvoice ? String(matchedInvoice._id) : undefined;

      return {
        _id: String(l._id),
        companyName: l.companyName || 'Prospective Client',
        contactPerson: l.contactPerson || 'Contact Person',
        designation: l.designation,
        phone: l.mobile,
        email: l.email,
        city: l.city || l.qualification?.city || 'Indore',
        sourcePlatform: l.source,
        serviceInterested: l.qualification?.campaignObjective || 'Outdoor Advertising',
        stage,
        dealValue: dealValueRupees,
        claimedStatus: (isClaimed ? 'claimed' : 'unclaimed') as 'claimed' | 'unclaimed',
        claimedByName,
        claimedAt: l.claimedAt,
        createdAt: l.createdAt,
        isLiveCrmLead: true,
        invoiceNumber,
        invoiceAmount,
        taxableAmount,
        amountReceived,
        invoiceStatus,
        invoiceId,
      };
    });

    // 2. Fetch manual marketing leads
    const mappedManualLeads = manualDocs.map((m: any) => {
      const matchedInvoice = matchInvoiceForLead(m.phone, m.companyName);
      const invoiceNumber = matchedInvoice ? matchedInvoice.invoiceNumber : undefined;
      const invoiceAmount = matchedInvoice ? Math.round(Number(matchedInvoice.totalAmount || 0) / 100) : undefined;
      const taxableAmount = matchedInvoice ? Math.round(Number(matchedInvoice.taxableAmount || matchedInvoice.subtotal || 0) / 100) : undefined;
      const amountReceived = matchedInvoice ? Math.round(Number(matchedInvoice.amountReceived || 0) / 100) : undefined;
      const invoiceStatus = matchedInvoice ? matchedInvoice.status : undefined;
      const invoiceId = matchedInvoice ? String(matchedInvoice._id) : undefined;

      return {
        _id: String(m._id),
        companyName: m.companyName,
        contactPerson: m.contactPerson,
        designation: m.designation,
        phone: m.phone,
        email: m.email,
        city: m.city,
        sourcePlatform: m.sourcePlatform,
        serviceInterested: m.serviceInterested,
        stage: m.stage,
        dealValue: m.dealValue || 0,
        claimedStatus: 'unclaimed' as const,
        createdAt: m.createdAt,
        isLiveCrmLead: false,
        invoiceNumber,
        invoiceAmount,
        taxableAmount,
        amountReceived,
        invoiceStatus,
        invoiceId,
      };
    });

    // 3. Combine both streams
    const allCombined = [...mappedCrmLeads, ...mappedManualLeads].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

    // 4. Calculate real-time counts across the entire inbound lead pool
    const counts = {
      total: allCombined.length,
      unclaimed: allCombined.filter((l) => l.claimedStatus === 'unclaimed' && l.stage !== 'Won' && l.stage !== 'Lost').length,
      claimed: allCombined.filter((l) => l.claimedStatus === 'claimed' && l.stage !== 'Won' && l.stage !== 'Lost').length,
      won: allCombined.filter((l) => l.stage === 'Won').length,
      lost: allCombined.filter((l) => l.stage === 'Lost').length,
    };

    // 5. Apply filters for presentation
    let filtered = allCombined;

    if (filters.claimFilter && filters.claimFilter !== 'all') {
      if (filters.claimFilter === 'unclaimed') {
        filtered = filtered.filter((l) => l.claimedStatus === 'unclaimed' && l.stage !== 'Won' && l.stage !== 'Lost');
      } else if (filters.claimFilter === 'claimed') {
        filtered = filtered.filter((l) => l.claimedStatus === 'claimed' && l.stage !== 'Won' && l.stage !== 'Lost');
      } else if (filters.claimFilter === 'won') {
        filtered = filtered.filter((l) => l.stage === 'Won');
      } else if (filters.claimFilter === 'lost') {
        filtered = filtered.filter((l) => l.stage === 'Lost');
      }
    }

    if (filters.platform && filters.platform !== 'All') {
      filtered = filtered.filter((l) =>
        (l.sourcePlatform || '').toLowerCase().includes(filters.platform!.toLowerCase())
      );
    }

    if (filters.stage && filters.stage !== 'All') {
      filtered = filtered.filter((l) => l.stage === filters.stage);
    }

    // 6. Slice for pagination
    const page = Math.max(1, Number(filters.page) || 1);
    const limit = Math.max(1, Math.min(100, Number(filters.limit) || 15));
    const totalMatching = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalMatching / limit));
    const paginatedLeads = filtered.slice((page - 1) * limit, page * limit);

    return {
      leads: paginatedLeads,
      counts,
      pagination: {
        page,
        limit,
        total: totalMatching,
        totalPages,
      },
    };
  }

  static async updateLeadStage(
    leadId: string,
    input: { stage: string; dealValue?: number; lostReason?: string; notes?: string }
  ): Promise<any> {
    // Check if it's a live CRM Lead
    const crmLead = await Lead.findOne({ _id: new Types.ObjectId(leadId), deletedAt: null });
    if (crmLead) {
      if (input.stage === 'Won') {
        if (!input.dealValue || input.dealValue <= 0) {
          throw new ValidationError('Deal value is mandatory when marking a lead as Won');
        }
        crmLead.status = 'Won';
        if (!crmLead.qualification) {
          crmLead.qualification = {} as any;
        }
        crmLead.qualification!.budget = Math.round(input.dealValue * 100);
      } else if (input.stage === 'Lost') {
        crmLead.status = 'Lost';
      } else if (input.stage === 'Contacted') {
        crmLead.status = 'Contacted';
      } else if (input.stage === 'Proposal Sent') {
        crmLead.status = 'Proposal Sent';
      } else if (input.stage === 'Negotiation') {
        crmLead.status = 'Negotiation';
      } else if (input.stage === 'Meeting Done') {
        crmLead.status = 'Qualified';
      } else if (input.stage === 'New') {
        crmLead.status = 'New';
      }
      await crmLead.save();
      return crmLead;
    }

    // Otherwise update MarketingLead
    const lead = await MarketingLead.findOne({ _id: new Types.ObjectId(leadId), deletedAt: null });
    if (!lead) throw new NotFoundError('Lead not found');

    if (input.stage === 'Won') {
      if (!input.dealValue || input.dealValue <= 0) {
        throw new ValidationError('Deal value is mandatory when marking a lead as Won');
      }
      lead.dealValue = input.dealValue;
    } else if (input.stage === 'Lost') {
      lead.lostReason = input.lostReason || 'Not interested';
    }

    lead.stage = input.stage;
    if (input.notes) lead.notes = input.notes;
    await lead.save();
    return lead;
  }

  // ─── 5. EXECUTIVE OVERVIEW & ROI ANALYTICS ────────────────────────────────
  static async getDashboardOverview(monthStr?: string): Promise<any> {
    const targetMonth = monthStr || new Date().toISOString().slice(0, 7); // e.g. '2026-10'
    const [year, month] = targetMonth.split('-').map(Number);
    const startOfMonth = new Date(year, month - 1, 1);
    const endOfMonth = new Date(year, month, 0, 23, 59, 59);

    const MARKETING_SOURCES: LeadSource[] = ['Instagram', 'Facebook', 'JustDial', 'Website', 'WhatsApp', 'Email', 'Referral'];

    const [budgetDoc, spends, manualLeads, crmLeads, tasks, financeInvoices] = await Promise.all([
      MarketingBudget.findOne({ month: targetMonth, deletedAt: null }).lean(),
      MarketingSpend.find({ date: { $gte: startOfMonth, $lte: endOfMonth }, deletedAt: null }).lean(),
      MarketingLead.find({ createdAt: { $gte: startOfMonth, $lte: endOfMonth }, deletedAt: null }).lean(),
      (Lead as any).find({
        createdAt: { $gte: startOfMonth, $lte: endOfMonth },
        deletedAt: null,
        source: { $in: MARKETING_SOURCES },
      }).lean(),
      MarketingTask.find({ deletedAt: null }).lean(),
      (Invoice as any).find({ isDeleted: false }).lean(),
    ]);

    const cleanPhone = (phone?: string) => (phone || '').replace(/\D/g, '').slice(-10);

    let verifiedInvoicedRevenue = 0;
    let verifiedCollectedCash = 0;
    let linkedInvoicesCount = 0;

    for (const l of [...manualLeads, ...crmLeads]) {
      const pDigits = cleanPhone(l.mobile || (l as any).phone);
      const cLower = (l.companyName || '').trim().toLowerCase();
      const matched = financeInvoices.find((inv: any) => {
        const invPhone = cleanPhone(inv.contactMobile);
        if (pDigits && invPhone && pDigits === invPhone) return true;
        const invParty = (inv.partyName || '').trim().toLowerCase();
        if (cLower && invParty && (cLower === invParty || cLower.includes(invParty) || invParty.includes(cLower))) {
          return true;
        }
        return false;
      });
      if (matched) {
        linkedInvoicesCount++;
        verifiedInvoicedRevenue += Math.round(Number(matched.totalAmount || 0) / 100);
        verifiedCollectedCash += Math.round(Number(matched.amountReceived || 0) / 100);
      }
    }

    const mappedCrmLeads = crmLeads.map((l: any) => ({
      sourcePlatform: l.source,
      city: l.city || l.qualification?.city || 'Indore',
      stage: l.status === 'Won' ? 'Won' : l.status === 'Lost' || l.status === 'Rejected' ? 'Lost' : 'New',
      dealValue: l.status === 'Won' && l.qualification?.budget ? Math.round(Number(l.qualification.budget) / 100) : 0,
    }));

    const leads = [
      ...manualLeads.map((m) => ({
        sourcePlatform: m.sourcePlatform,
        city: m.city,
        stage: m.stage,
        dealValue: m.dealValue || 0,
      })),
      ...mappedCrmLeads,
    ];

    // No made-up default: a month without a budget is shown as "not set".
    const isBudgetSet = Boolean(budgetDoc);
    const plannedBudget = budgetDoc?.plannedAmount ?? 0;
    const totalSpend = spends.reduce((sum, s) => sum + s.amount, 0);

    const budgetUtilizationPct =
      isBudgetSet && plannedBudget > 0 ? Math.round((totalSpend / plannedBudget) * 100) : null;
    const isBudgetAlert = budgetUtilizationPct !== null && budgetUtilizationPct >= 90;

    const totalLeads = leads.length;
    const wonLeads = leads.filter((l) => l.stage === 'Won');
    const totalWonRevenue = wonLeads.reduce((sum, l) => sum + (l.dealValue || 0), 0);

    // ROI & ROAS Formulas
    const netRoi = totalSpend > 0 ? Math.round(((totalWonRevenue - totalSpend) / totalSpend) * 100) : 0;
    const roas = totalSpend > 0 ? parseFloat((totalWonRevenue / totalSpend).toFixed(2)) : 0;
    const cpl = totalLeads > 0 ? Math.round(totalSpend / totalLeads) : 0;

    // Platform Breakdown Matrix (Aligned with Spend & Lead Dropdown options)
    const platformDefs = [
      { id: 'Instagram', aliases: ['instagram', 'insta', 'meta'] },
      { id: 'Facebook', aliases: ['facebook', 'fb'] },
      { id: 'Google Ads', aliases: ['google'] },
      { id: 'Justdial', aliases: ['justdial'] },
      { id: 'WhatsApp Business', aliases: ['whatsapp'] },
      { id: 'LinkedIn', aliases: ['linkedin'] },
      { id: 'Print / Hoardings', aliases: ['print', 'hoarding', 'ooh'] },
      { id: 'Other', aliases: [] },
    ];

    const knownKeywords = ['meta', 'facebook', 'instagram', 'google', 'justdial', 'linkedin', 'whatsapp', 'print', 'hoarding'];

    const platformMatrix = platformDefs.map(({ id, aliases }) => {
      const pSpends = spends.filter((s) => {
        const plat = (s.platform || '').toLowerCase();
        if (id === 'Other') {
          return !knownKeywords.some((k) => plat.includes(k));
        }
        return aliases.some((a) => plat.includes(a));
      });

      const pLeads = leads.filter((l) => {
        const plat = (l.sourcePlatform || '').toLowerCase();
        if (id === 'Other') {
          return !knownKeywords.some((k) => plat.includes(k));
        }
        return aliases.some((a) => plat.includes(a));
      });

      const pSpendAmount = pSpends.reduce((sum, s) => sum + (Number(s.amount) || 0), 0);
      const pWon = pLeads.filter((l) => l.stage === 'Won');
      const pRevenue = pWon.reduce((sum, l) => sum + (Number(l.dealValue) || 0), 0);
      const pRoi = pSpendAmount > 0 ? parseFloat((pRevenue / pSpendAmount).toFixed(1)) : 0;

      return {
        platform: id,
        spend: pSpendAmount,
        leadsCount: pLeads.length,
        wonCount: pWon.length,
        revenue: pRevenue,
        roasMultiplier: pRoi,
      };
    });

    // City Breakdown Matrix (Dynamic, capturing standard cities + active cities from DB)
    const standardCities = ['Jaipur', 'Indore', 'Delhi NCR', 'Mumbai', 'Bangalore', 'National'];
    const activeCities = Array.from(
      new Set([
        ...spends.map((s) => s.city).filter(Boolean),
        ...leads.map((l) => l.city).filter(Boolean),
        ...standardCities,
      ])
    ).slice(0, 6);

    const cityMatrix = activeCities.map((c) => {
      const cSpends = spends.filter((s) => (s.city || '').toLowerCase() === c.toLowerCase());
      const cLeads = leads.filter((l) => (l.city || '').toLowerCase() === c.toLowerCase());
      const cSpendAmount = cSpends.reduce((sum, s) => sum + (Number(s.amount) || 0), 0);
      const cWon = cLeads.filter((l) => l.stage === 'Won');
      const cRevenue = cWon.reduce((sum, l) => sum + (Number(l.dealValue) || 0), 0);

      return {
        city: c,
        spend: cSpendAmount,
        leadsCount: cLeads.length,
        wonCount: cWon.length,
        revenue: cRevenue,
      };
    });

    return {
      month: targetMonth,
      budget: {
        isSet: isBudgetSet,
        planned: isBudgetSet ? plannedBudget : null,
        spent: totalSpend,
        remaining: isBudgetSet ? plannedBudget - totalSpend : null,
        utilizationPct: budgetUtilizationPct,
        isAlert: isBudgetAlert,
      },
      metrics: {
        totalLeads,
        wonDealsCount: wonLeads.length,
        totalRevenue: totalWonRevenue,
        netRoiPct: netRoi,
        roas,
        cpl,
        verifiedInvoicedRevenue,
        verifiedCollectedCash,
        linkedInvoicesCount,
      },
      tasksSummary: {
        total: tasks.length,
        completed: tasks.filter((t) => t.status === 'Done').length,
        inProgress: tasks.filter((t) => t.status === 'In Progress').length,
        stale: tasks.filter((t) => t.staleAlert).length,
      },
      platformMatrix,
      cityMatrix,
    };
  }
}
