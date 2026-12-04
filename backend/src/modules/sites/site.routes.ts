import { Router } from "express";
import { requireAuth } from "../../core/auth/auth-middleware.js";
import { requirePermission, requireRole } from "../../core/rbac/index.js";

import {
  createSite,
  getSitesController,
  getSite,
  updateSiteController,
  importSites,
  getStates,
  getCities,
  getSalesPeople,
  getTeam,
} from "./site.controller.js";

const router = Router();

router.use(requireAuth);

/* CREATE ATR */
router.post(
  "/",
  requirePermission("sites.manage"),
  createSite,
);

/* GET ALL ATR */
router.get(
  "/",
  requirePermission("sites.view"),
  getSitesController,
);

/* STATE OPTIONS */
router.get(
  "/options/states",
  requirePermission("sites.view"),
  getStates,
);

/* CITY OPTIONS */
router.get(
  "/options/cities",
  requirePermission("sites.view"),
  getCities,
);

/* SALES PEOPLE — Sales department employees for the ATR form dropdown */
router.get(
  "/options/sales-people",
  requirePermission("sites.manage"),
  getSalesPeople,
);

/* TEAM PERFORMANCE — per person ATRs + vendors */
router.get(
  "/team",
  // Scoped in the service: own / own + direct reports / everyone
  requirePermission("sites.view"),
  getTeam,
);

/* CSV IMPORT */
router.post(
  "/import",
  requirePermission("sites.manage"),
  // Imported rows have no creator, so only Operations / Admin import (as before)
  requireRole(["admin", "ops", "ops_manager"]),
  importSites,
);

/* GET ONE ATR */
router.get(
  "/:id",
  requirePermission("sites.view"),
  getSite,
);

/* UPDATE ATR */
router.patch(
  "/:id",
  requirePermission("sites.manage"),
  updateSiteController,
);

export default router;
