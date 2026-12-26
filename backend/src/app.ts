import cors from 'cors';
import express, { Request, Response } from 'express';
import { config } from './config/index.js';
import './core/context.js';
import { auditMiddleware } from './core/audit/index.js';
import authRoutes from './core/auth/auth-routes.js';
import fileRoutes from './core/files/files-routes.js';
import { errorHandler, notFoundHandler } from './core/http/error-middleware.js';
import notificationRoutes from './core/notifications/notifications-routes.js';
import profileRoutes from './core/profile/profile-routes.js';
import employeeRoutes from './modules/employees/employees.routes.js';
import { attendanceRoutes } from './modules/HR/routes/attendance.routes.js';
import leaveTypeRoutes, {
  employeeLeaveBalanceRouter,
  leaveBalancesRouter,
  leaveRoutes,
} from './modules/HR/routes/leave.routes.js';
import { holidayRoutes } from './modules/HR/routes/holiday.routes.js';

const app = express();

app.use(
  cors({
    origin: function (origin, callback) {
      if (!origin) return callback(null, true);

      const isAllowed =
        config.cors.origins.includes('*') ||
        config.cors.origins.includes(origin) ||
        /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+):\d+$/.test(
          origin,
        );

      if (isAllowed) {
        callback(null, true);
      } else {
        callback(new Error('Not allowed by CORS'));
      }
    },
    credentials: true,
  }),
);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

/**
 * Global audit log. Mounted before the routes so it can hook the response, but
 * it reads `req.ctx` at finish time — by which point requireAuth has run.
 * Every successful create/update/delete is recorded without module authors
 * doing anything.
 */
if (config.audit.enabled) {
  app.use(auditMiddleware);
}

// Health check — used by the deployment and by the frontend to detect a dead API.
app.get('/api/health', (_req: Request, res: Response) => {
  res.status(200).json({
    status: 'ok',
    env: config.nodeEnv,
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  });
});

// --- Core ---------------------------------------------------------------------
app.use('/api/auth', authRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/files', fileRoutes);
app.use('/api/profile', profileRoutes);

import chatbotRoutes from './modules/chatbot/chatbot.routes.js';
import { ChatbotController } from './modules/chatbot/chatbot.controller.js';
import { requireAuth } from './core/auth/auth-middleware.js';
import { asyncHandler } from './core/http/asyncHandler.js';
app.use('/api/chatbot', chatbotRoutes);
app.get('/charts/:filename', asyncHandler(ChatbotController.getChart));
app.get('/api/conversations', requireAuth, asyncHandler(ChatbotController.listConversations));
app.get('/api/conversations/:id', requireAuth, asyncHandler(ChatbotController.getConversation));
app.delete('/api/conversations/:id', requireAuth, asyncHandler(ChatbotController.deleteConversation));
app.post('/api/tool', requireAuth, asyncHandler(ChatbotController.executeTool));
app.post('/api/chat', requireAuth, asyncHandler(ChatbotController.sendMessage));

import { leadRoutes } from './modules/leads/leads.routes.js';

import vendorRoutes from './modules/vendors/vendor.routes.js';
import siteRoutes from './modules/sites/site.routes.js';
import powAtrRoutes from './modules/pow-atrs/pow-atr.routes.js';
import campaignRoutes from './modules/campaigns/campaign.routes.js';
import escalationRoutes from './modules/escalations/escalation.routes.js';
import purchaseOrderRoutes from './modules/purchase-orders/purchase-order.routes.js';
import proofRoutes from './modules/proofs/proof.routes.js';

import quotationsRoutes, {
  publicQuotationsRoutes,
} from './modules/quotations/quotations.routes.js';

// Public unauthenticated proposal routes
app.use('/api/q', publicQuotationsRoutes);
app.use('/q', publicQuotationsRoutes);

// --- Modules ------------------------------------------------------------------
// G1 — the reference module. Copy its structure.
app.use('/api/employees', employeeRoutes);
app.use('/api/leads', leadRoutes);

app.use('/api/vendors', vendorRoutes);
app.use('/api/sites', siteRoutes);
// Proof of Work ATRs (second ATR type on the Operation ATR page)
app.use('/api/pow-atrs', powAtrRoutes);
app.use('/api/campaigns', campaignRoutes);
app.use('/api', escalationRoutes);

app.use('/api/purchase-orders', purchaseOrderRoutes);
app.use('/api/proofs', proofRoutes);
app.use('/api/quotations', quotationsRoutes);

import financeRoutes from './modules/finance/routes/finance.routes.js';
app.use('/api/finance', financeRoutes);

import dashboardRoutes from './modules/dashboard/dashboard.routes.js';
app.use('/api/dashboard', dashboardRoutes);

//attendance & shift configs
app.use('/api/attendance', attendanceRoutes);

import { shiftConfigRoutes } from './modules/HR/routes/shift-config.routes.js';
app.use('/api/shift-configs', shiftConfigRoutes);

import { reportsRoutes } from './modules/HR/routes/reports.routes.js';
app.use('/api/reports', reportsRoutes);

// G3 — Leave Types, Quotas & Balances. The legacy leave router is retained
// only for later migration work and is not mounted as a second G3 API.
app.use('/api/leave-types', leaveTypeRoutes);
app.use('/api/leave-balances', leaveBalancesRouter);
app.use('/api/employees', employeeLeaveBalanceRouter);
app.use('/api/leave-requests', leaveRoutes);
app.use('/api/holidays', holidayRoutes);

import candidateRoutes from './modules/candidates/candidates.routes.js';
app.use('/api/candidates', candidateRoutes);

import hrAtrRoutes from './modules/hr-atr/hr-atr.routes.js';
app.use('/api/hr-atr', hrAtrRoutes);

import financeAtrRoutes from './modules/finance-atr/finance-atr.routes.js';
app.use('/api/finance-atr', financeAtrRoutes);

import marketingRoutes from './modules/marketing/marketing.routes.js';
app.use('/api/marketing', marketingRoutes);

import { documentSignatureRoutes } from './modules/settings/document-signature.js';
app.use('/api/settings/document-signature', documentSignatureRoutes);

import { companyProfileRoutes } from './modules/settings/company-profile.js';
app.use('/api/settings/company', companyProfileRoutes);

import auditRoutes from './modules/audit/audit.routes.js';
app.use('/api/audit', auditRoutes);

import exceptionsRoutes from './modules/exceptions/exceptions.routes.js';
app.use('/api/exceptions', exceptionsRoutes);

import payrollRoutes from './modules/payroll/payroll.routes.js';
app.use('/api/payroll', payrollRoutes);

// 404 then the central error handler — both must stay last.
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
