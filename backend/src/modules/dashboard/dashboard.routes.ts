import { Router } from 'express';
import { requireAuth } from '../../core/auth/auth-middleware.js';
import { asyncHandler } from '../../core/http/asyncHandler.js';
import { requireRole } from '../../core/rbac/index.js';
import { dashboardController } from './dashboard.controller.js';
import { getHrDashboard, getMyDashboard, getOpsDashboard } from './role-dashboards.service.js';
import { getSalesDashboard } from './sales-dashboard.service.js';
import { getMarketingDashboard } from './marketing-dashboard.service.js';
import { getOpsSummary } from './ops-summary.service.js';

const router = Router();

router.get('/overview', requireAuth, asyncHandler(dashboardController.getOverview));

// Role dashboards — see role-dashboards.service.ts
router.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json({ success: true, data: await getMyDashboard(req.ctx!) });
  }),
);
router.get(
  '/hr',
  requireAuth,
  requireRole(['hr', 'admin']),
  asyncHandler(async (_req, res) => {
    res.json({ success: true, data: await getHrDashboard() });
  }),
);
router.get(
  '/ops',
  requireAuth,
  requireRole(['ops', 'ops_manager', 'admin', 'manager']),
  asyncHandler(async (req, res) => {
    res.json({ success: true, data: await getOpsDashboard(req.ctx!) });
  }),
);
// Operations Manager summary cards: total sales / purchase / profit for ?from=&to=
// (YYYY-MM-DD, India time). Whole-company billed amounts, with and without GST.
router.get(
  '/ops/summary',
  requireAuth,
  requireRole(['ops_manager', 'admin', 'manager']),
  asyncHandler(async (req, res) => {
    res.json({ success: true, data: await getOpsSummary(String(req.query.from ?? ''), String(req.query.to ?? '')) });
  }),
);
router.get(
  '/sales',
  requireAuth,
  requireRole(['sales_agent', 'senior_sales_executive', 'sales_team_lead', 'sales_manager', 'admin', 'manager']),
  asyncHandler(async (req, res) => {
    res.json({ success: true, data: await getSalesDashboard(req.ctx!) });
  }),
);

router.get(
  '/marketing',
  requireAuth,
  requireRole(['marketing_executive', 'marketing_manager', 'admin', 'manager']),
  asyncHandler(async (req, res) => {
    res.json({ success: true, data: await getMarketingDashboard(req.ctx!) });
  }),
);

export default router;
