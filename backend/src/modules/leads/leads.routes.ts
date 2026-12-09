import { Router } from 'express';
import { asyncHandler } from '../../core/http/asyncHandler.js';
import { requirePermission } from '../../core/rbac/index.js';
import { requireAuth } from '../../core/auth/auth-middleware.js';
import { uploadSingle } from '../../core/files/index.js';
import { LeadsController } from './leads.controller.js';
import { ForbiddenError } from '../../core/errors/index.js';
import {
  canSeeSalesAtrTeam,
  getSalesAtrTeam,
  listSalesAtrs,
} from './sales-atr.service.js';

export const leadRoutes = Router();

// A1: Public Webhook Intake route (before requireAuth)
leadRoutes.post(
  '/intake',
  asyncHandler(LeadsController.intake),
);
leadRoutes.get(
  '/intake',
  asyncHandler(LeadsController.intake),
);

// Dedicated Justdial integration endpoint
leadRoutes.post(
  '/justdial',
  asyncHandler(LeadsController.intake),
);
leadRoutes.get(
  '/justdial',
  asyncHandler(LeadsController.intake),
);

// Protected routes
leadRoutes.use(requireAuth);

leadRoutes.get(
  '/',
  requirePermission('leads.view'),
  asyncHandler(LeadsController.list),
);

leadRoutes.post(
  '/',
  requirePermission('leads.create'),
  asyncHandler(LeadsController.create),
);

leadRoutes.get(
  '/agents',
  requirePermission('leads.view'),
  asyncHandler(LeadsController.listAgents),
);

// Sales Manager: the people whose leads show under "Team Leads"
leadRoutes.get(
  '/team-members',
  requirePermission('leads.view'),
  asyncHandler(LeadsController.listTeamMembers),
);

leadRoutes.get(
  '/export',
  requirePermission('leads.view'),
  asyncHandler(LeadsController.exportCsv),
);

leadRoutes.get(
  '/cities',
  requirePermission('leads.view'),
  asyncHandler(LeadsController.getCities),
);

leadRoutes.get(
  '/stats',
  requirePermission('leads.view'),
  asyncHandler(LeadsController.getStats),
);

// Sales ATR page — follow-up / action logs across leads (scoped to own / direct reports / all)
leadRoutes.get(
  '/sales-atrs',
  requirePermission('leads.log_call'),
  asyncHandler(async (req, res) => {
    const q = req.query as Record<string, string | undefined>;
    const data = await listSalesAtrs(
      {
        from: q.from,
        to: q.to,
        userId: q.userId,
        followUpType: q.followUpType,
        search: q.search,
        page: q.page ? Number(q.page) : undefined,
        limit: q.limit ? Number(q.limit) : undefined,
      },
      req.ctx!,
    );
    res.json(data);
  }),
);

// Team Performance — Admin / General Manager / Sales Manager only (executives see only their own ATRs)
leadRoutes.get(
  '/sales-atrs/team',
  requirePermission('leads.log_call'),
  asyncHandler(async (req, res) => {
    if (!canSeeSalesAtrTeam(req.ctx!.user.role)) {
      throw new ForbiddenError('Only managers can see team performance');
    }
    const q = req.query as Record<string, string | undefined>;
    res.json(await getSalesAtrTeam({ from: q.from, to: q.to, teamOf: q.teamOf }, req.ctx!));
  }),
);

leadRoutes.get(
  '/:id',
  requirePermission('leads.view'),
  asyncHandler(LeadsController.get),
);

leadRoutes.patch(
  '/:id',
  requirePermission('leads.update'),
  asyncHandler(LeadsController.update),
);

leadRoutes.patch(
  '/:id/status',
  requirePermission('leads.update'),
  asyncHandler(LeadsController.changeStatus),
);

leadRoutes.patch(
  '/:id/contact-outcome',
  requirePermission('leads.update'),
  asyncHandler(LeadsController.setContactOutcome),
);

leadRoutes.patch(
  '/:id/contact-remark',
  requirePermission('leads.update'),
  asyncHandler(LeadsController.updateContactRemark),
);

leadRoutes.patch(
  '/:id/qualify',
  requirePermission('leads.update'),
  asyncHandler(LeadsController.qualify),
);

leadRoutes.post(
  '/:id/claim',
  requirePermission('leads.claim'),
  asyncHandler(LeadsController.claim),
);

leadRoutes.post(
  '/:id/log-call',
  requirePermission('leads.log_call'),
  asyncHandler(LeadsController.logCall),
);

leadRoutes.post(
  '/:id/follow-up',
  requirePermission('leads.log_call'),
  asyncHandler(LeadsController.logFollowUp),
);

leadRoutes.post(
  '/:id/approve',
  requirePermission('leads.update'),
  asyncHandler(LeadsController.managerApprove),
);

leadRoutes.get(
  '/:id/activity',
  requirePermission('leads.view'),
  asyncHandler(LeadsController.getActivity),
);

leadRoutes.post(
  '/:id/documents',
  requirePermission('leads.update'),
  uploadSingle('file'),
  asyncHandler(LeadsController.uploadDocument),
);

leadRoutes.delete(
  '/:id/documents/:docId',
  requirePermission('leads.update'),
  asyncHandler(LeadsController.deleteDocument),
);

