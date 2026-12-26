import { Router } from 'express';

import { requireAuth } from '../../core/auth/auth-middleware.js';
import { UnauthorizedError } from '../../core/errors/index.js';
import { asyncHandler } from '../../core/http/asyncHandler.js';
import { requirePermission } from '../../core/rbac/index.js';
import { financeAtrService } from './finance-atr.service.js';
import { createFinanceAtrSchema, listFinanceAtrQuerySchema, updateFinanceAtrSchema } from './finance-atr.validator.js';

/** Finance ATR: daily work record of the Finance team (own for Finance, everyone’s for Admin / GM). */
const router = Router();
router.use(requireAuth, requirePermission('finance_atr.self'));

router.get(
  '/',
  asyncHandler(async (req, res) => {
    if (!req.ctx) throw new UnauthorizedError();
    res.json(await financeAtrService.list(listFinanceAtrQuerySchema.parse(req.query), req.ctx));
  }),
);

router.get(
  '/people',
  asyncHandler(async (req, res) => {
    if (!req.ctx) throw new UnauthorizedError();
    res.json({ people: await financeAtrService.people(req.ctx) });
  }),
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    if (!req.ctx) throw new UnauthorizedError();
    const entry = await financeAtrService.create(createFinanceAtrSchema.parse(req.body), req.ctx);
    res.status(201).json({ message: 'Work entry saved', entry });
  }),
);

router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    if (!req.ctx) throw new UnauthorizedError();
    const entry = await financeAtrService.update(String(req.params.id), updateFinanceAtrSchema.parse(req.body), req.ctx);
    res.json({ message: 'Work entry updated', entry });
  }),
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    if (!req.ctx) throw new UnauthorizedError();
    await financeAtrService.remove(String(req.params.id), req.ctx);
    res.json({ success: true, message: 'Work entry deleted' });
  }),
);

export default router;
