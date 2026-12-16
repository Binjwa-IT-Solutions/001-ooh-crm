import { Router, type Request } from "express";

import { requireAuth } from "../../core/auth/auth-middleware.js";
import { asyncHandler } from "../../core/http/asyncHandler.js";
import { UnauthorizedError } from "../../core/errors/index.js";
import { requirePermission } from "../../core/rbac/index.js";
import type { AtrViewer } from "../sites/site.service.js";
import { createPowAtr, listPowAtrs, updatePowAtr } from "./pow-atr.service.js";
import { powAtrInputSchema, powAtrQuerySchema } from "./pow-atr.validator.js";

/** Proof of Work ATRs — same access as Operation ATRs (view: sites.view, fill: sites.manage). */
const router = Router();
router.use(requireAuth);

function viewerOf(req: Request): AtrViewer {
  const u = req.ctx?.user;
  if (!u) throw new UnauthorizedError();
  return { id: u.id, name: u.name, role: u.role };
}

router.get(
  "/",
  requirePermission("sites.view"),
  asyncHandler(async (req, res) => {
    const data = await listPowAtrs(powAtrQuerySchema.parse(req.query), viewerOf(req));
    res.json({ success: true, data });
  }),
);

router.post(
  "/",
  requirePermission("sites.manage"),
  asyncHandler(async (req, res) => {
    const data = await createPowAtr(powAtrInputSchema.parse(req.body ?? {}), viewerOf(req));
    res.status(201).json({ success: true, data });
  }),
);

router.patch(
  "/:id",
  requirePermission("sites.manage"),
  asyncHandler(async (req, res) => {
    const data = await updatePowAtr(String(req.params.id), powAtrInputSchema.parse(req.body ?? {}), viewerOf(req));
    res.json({ success: true, data });
  }),
);

export default router;
