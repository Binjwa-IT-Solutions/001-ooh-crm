import { Router } from 'express';
import { asyncHandler } from '../../core/http/asyncHandler.js';
import { requireAuth } from '../../core/auth/auth-middleware.js';
import { requirePermission } from '../../core/rbac/index.js';
import { MarketingController } from './marketing.controller.js';
import { requireMarketingAccess } from './marketing.access.js';
import { uploadMany } from '../../core/files/index.js';
import { MARKETING_MEDIA_MAX_BYTES, MARKETING_MEDIA_MIME_TYPES } from './marketing.validator.js';

export const marketingRoutes = Router();

// Everyone here is on the Marketing team (or admin / General Manager).
marketingRoutes.use(requireAuth, requireMarketingAccess);

// Team-wide and money views: Marketing Manager, General Manager, Admin.
const manage = requirePermission('marketing.manage');

// 1. Daily Logs
marketingRoutes.post('/daily-logs', asyncHandler(MarketingController.submitDailyLog));
marketingRoutes.get('/daily-logs', asyncHandler(MarketingController.listDailyLogs));
marketingRoutes.get('/daily-logs/summary', manage, asyncHandler(MarketingController.getManagerDailySummary));

// 2. Tasks & Content
marketingRoutes.get('/team-members', asyncHandler(MarketingController.getTeamMembers));
marketingRoutes.post('/tasks', asyncHandler(MarketingController.createTask));
marketingRoutes.get('/tasks', asyncHandler(MarketingController.listTasks));
marketingRoutes.patch('/tasks/:id/status', asyncHandler(MarketingController.updateTaskStatus));
marketingRoutes.patch('/tasks/:id', asyncHandler(MarketingController.updateTask));
// Finished work on a task (optional; usually added when marking it Done).
marketingRoutes.post('/tasks/:id/media', uploadMany('files', 3, MARKETING_MEDIA_MIME_TYPES, MARKETING_MEDIA_MAX_BYTES), asyncHandler(MarketingController.addTaskMedia));
marketingRoutes.delete('/tasks/:id/media/:mediaId', asyncHandler(MarketingController.removeTaskMedia));

// 3. Budget & Spend
marketingRoutes.post('/budget', manage, asyncHandler(MarketingController.setBudget));
marketingRoutes.get('/budget/:month', manage, asyncHandler(MarketingController.getBudget));
marketingRoutes.post('/spend', manage, asyncHandler(MarketingController.recordSpend));
marketingRoutes.get('/spend', manage, asyncHandler(MarketingController.listSpends));

// 4. Leads & Attribution
marketingRoutes.post('/leads', manage, asyncHandler(MarketingController.createLead));
marketingRoutes.get('/leads', manage, asyncHandler(MarketingController.listLeads));
marketingRoutes.patch('/leads/:id/stage', manage, asyncHandler(MarketingController.updateLeadStage));

// 5. Dashboard Overview
marketingRoutes.get('/overview', manage, asyncHandler(MarketingController.getOverview));

export default marketingRoutes;
