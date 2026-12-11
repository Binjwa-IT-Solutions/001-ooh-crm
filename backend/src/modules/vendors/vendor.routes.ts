import { Router } from "express";

import { requireAuth } from "../../core/auth/auth-middleware.js";
import { uploadMany } from "../../core/files/index.js";
import { requireAnyPermission, requirePermission } from "../../core/rbac/index.js";
import * as controller from "./vendor.controller.js";

/** Vendor paperwork: PDFs, scans/photos, Word and Excel files. */
export const VENDOR_DOCUMENT_MIME_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
];

/** Up to 10 files per request (the shared upload limit). */
const uploadDocuments = uploadMany("files", 10, VENDOR_DOCUMENT_MIME_TYPES);

/**
 * Adding a vendor (and its paperwork) is open to Finance too (finance.manage),
 * as on the Purchase Order form. Editing, status changes and blacklisting stay
 * with vendors.manage (Operations / Admin / GM).
 */
const canCreateVendor = requireAnyPermission("vendors.manage", "finance.manage");

const router = Router();

router.use(requireAuth);

/* List / Filters */

router.get(
  "/",
  requirePermission("vendors.view"),
  controller.list,
);

router.get(
  "/filters",
  requirePermission("vendors.view"),
  controller.filters,
);

/* Vendor details */

router.get(
  "/:id/sites",
  requirePermission("vendors.view"),
  controller.getSites,
);

router.get(
  "/:id",
  requirePermission("vendors.view"),
  controller.getById,
);

/* Create / Update */

router.post(
  "/",
  canCreateVendor,
  controller.create,
);

router.patch(
  "/:id",
  requirePermission("vendors.manage"),
  controller.update,
);

/* Status */

router.patch(
  "/:id/activate",
  requirePermission("vendors.manage"),
  controller.activate,
);

router.patch(
  "/:id/deactivate",
  requirePermission("vendors.manage"),
  controller.deactivate,
);

router.patch(
  "/:id/blacklist",
  requirePermission("vendors.manage"),
  controller.blacklist,
);

/* Registration */

router.patch(
  "/:id/registration-status",
  requirePermission("vendors.manage"),
  controller.registrationStatus,
);

/* Documents */

router.post(
  "/:id/documents",
  canCreateVendor,
  uploadDocuments,
  controller.addDocuments,
);

router.delete(
  "/:id/documents/:documentId",
  requirePermission("vendors.manage"),
  controller.removeDocument,
);

export default router;