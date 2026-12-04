
import type { Request, Response } from "express";

import {
  createSite as createSiteService,
  getSites,
  getSiteById,
  updateSite,
  importSitesFromCsv,
  getSiteStates,
  getSiteCities,
  getAtrTeam,
  type AtrViewer,
} from "./site.service.js";

/** The signed-in user, for ATR visibility (own / team / all). */
function viewerOf(req: Request): AtrViewer | undefined {
  const u = req.ctx?.user;
  return u ? { id: u.id, name: u.name, role: u.role } : undefined;
}

import { employeeService } from "../employees/employees.service.js";

import {
  createSiteSchema,
  updateSiteSchema,
  siteQuerySchema,
} from "./site.validator.js";

/* ----------------------------------
   CREATE ATR
----------------------------------- */

export async function createSite(
  req: Request,
  res: Response
) {
  try {
    const data =
      createSiteSchema.parse(req.body);

    const atr =
      await createSiteService(
        data,
        viewerOf(req)
      );

    return res.status(201).json({
      success: true,
      data: atr,
    });
  } catch (error: any) {
    return res.status(400).json({
      success: false,
      message:
        error?.message ||
        "Failed to create ATR",
    });
  }
}

/* ----------------------------------
   GET ALL ATR
----------------------------------- */

export async function getSitesController(
  req: Request,
  res: Response
) {
  try {
    const filters =
      siteQuerySchema.parse(req.query);

    const sites =
      await getSites(filters, viewerOf(req));

    return res.status(200).json({
      success: true,
      data: sites,
    });
  } catch (error: any) {
    return res.status(400).json({
      success: false,
      message:
        error?.message ||
        "Failed to fetch ATRs",
    });
  }
}

/* ----------------------------------
   GET SINGLE ATR
----------------------------------- */

export async function getSite(
  req: Request,
  res: Response
) {
  try {
    const id =
      String(req.params.id);

    const atr =
      await getSiteById(id, viewerOf(req));

    return res.status(200).json({
      success: true,
      data: atr,
    });
  } catch (error: any) {
    return res.status(404).json({
      success: false,
      message:
        error?.message ||
        "ATR not found",
    });
  }
}

/* ----------------------------------
   UPDATE ATR
----------------------------------- */

export async function updateSiteController(
  req: Request,
  res: Response
) {
  try {
    const id =
      String(req.params.id);

    const data =
      updateSiteSchema.parse(req.body);

    const atr =
      await updateSite(id, data, viewerOf(req));

    return res.status(200).json({
      success: true,
      data: atr,
    });
  } catch (error: any) {
    const message =
      error?.message ||
      "Failed to update ATR";

    const status =
      message.includes("48 hours") ||
      message.includes("Only Operations or Admin")
        ? 403
        : 400;

    return res.status(status).json({
      success: false,
      message,
    });
  }
}

/* ----------------------------------
   GET SAVED STATES
----------------------------------- */

export async function getStates(
  req: Request,
  res: Response
) {
  try {
    const search =
      typeof req.query.search === "string"
        ? req.query.search
        : "";

    const states =
      await getSiteStates(search);

    return res.status(200).json({
      success: true,
      data: states,
    });
  } catch (error: any) {
    return res.status(400).json({
      success: false,
      message:
        error?.message ||
        "Failed to fetch states",
    });
  }
}

/* ----------------------------------
   GET SAVED CITIES BY STATE
----------------------------------- */

export async function getCities(
  req: Request,
  res: Response
) {
  try {
    const state =
      typeof req.query.state === "string"
        ? req.query.state
        : "";

    const search =
      typeof req.query.search === "string"
        ? req.query.search
        : "";

    if (!state.trim()) {
      return res.status(400).json({
        success: false,
        message: "State is required",
      });
    }

    const cities =
      await getSiteCities(
        state,
        search
      );

    return res.status(200).json({
      success: true,
      data: cities,
    });
  } catch (error: any) {
    return res.status(400).json({
      success: false,
      message:
        error?.message ||
        "Failed to fetch cities",
    });
  }
}

/* ----------------------------------
   TEAM PERFORMANCE (ATRs + vendors per person)
----------------------------------- */

export async function getTeam(
  req: Request,
  res: Response
) {
  try {
    const viewer = viewerOf(req);
    if (!viewer) {
      return res.status(401).json({ success: false, message: "Sign in required" });
    }
    const str = (v: unknown) => (typeof v === "string" ? v : undefined);
    const data = await getAtrTeam(viewer, {
      from: str(req.query.from),
      to: str(req.query.to),
      teamOf: str(req.query.teamOf),
    });

    return res.status(200).json({ success: true, data });
  } catch (error: any) {
    return res.status(400).json({
      success: false,
      message: error?.message || "Failed to load team performance",
    });
  }
}

/* ----------------------------------
   SALES PEOPLE (for "Sales Person Name" dropdown)
----------------------------------- */

export async function getSalesPeople(
  _req: Request,
  res: Response
) {
  try {
    const people =
      await employeeService.listSalesPeopleOptions();

    return res.status(200).json({
      success: true,
      data: people,
    });
  } catch (error: any) {
    return res.status(400).json({
      success: false,
      message:
        error?.message ||
        "Failed to fetch sales people",
    });
  }
}

/* ----------------------------------
   CSV IMPORT
----------------------------------- */

export async function importSites(
  req: Request,
  res: Response
) {
  try {
    const csv =
      typeof req.body === "string"
        ? req.body
        : req.body?.csv;

    if (!csv) {
      return res.status(400).json({
        success: false,
        message: "CSV data is required",
      });
    }

    const result =
      await importSitesFromCsv(csv);

    return res.status(201).json(result);
  } catch (error: any) {
    return res.status(400).json({
      success: false,
      message:
        error?.message ||
        "CSV import failed",
    });
  }
}

