import { Router } from "express";

import { requireAuth } from "../../core/auth/auth-middleware.js";
import { requireAnyPermission } from "../../core/rbac/index.js";
import { uploadMany } from "../../core/files/index.js";
import { VENDOR_DOCUMENT_MIME_TYPES } from "../vendors/vendor.routes.js";
import * as controller from "./purchase-order.controller.js";

const uploadVendorDocuments = uploadMany("files", 10, VENDOR_DOCUMENT_MIME_TYPES);

// Finance builds POs from the Invoices page (Purchase Orders tab) without the PO module itself.
const canView = requireAnyPermission("purchase_orders.view", "finance.view");
const canManage = requireAnyPermission("purchase_orders.manage", "finance.manage");

const router = Router();

router.use(requireAuth);

router.get(
  "/",
  canView,
  controller.list,
);

router.get(
  "/campaign-options",
  canView,
  controller.campaignOptions,
);

router.get(
  "/vendor-options",
  canView,
  controller.vendorOptions,
);

router.post(
  "/vendors",
  canManage,
  controller.createVendor,
);

router.post(
  "/vendors/:id/documents",
  canManage,
  uploadVendorDocuments,
  controller.addVendorDocuments,
);

router.get(
  "/:id",
  canView,
  controller.getById,
);

router.post(
  "/",
  canManage,
  controller.create,
);

router.patch(
  "/:id",
  canManage,
  controller.update,
);

router.post(
  "/:id/issue",
  canManage,
  controller.issue,
);

router.post(
  "/:id/cancel",
  canManage,
  controller.cancel,
);

/* Purchase Order → Purchase Invoice (in place, like Proforma → Sales Invoice) */
router.post(
  "/:id/convert",
  canManage,
  controller.convertToPurchaseInvoice,
);

/* Payments to the vendor (saved as Vendor Payments linked to the PO) */
const canViewPayments = requireAnyPermission("purchase_orders.view", "finance.view_payments");
const canRecordPayments = requireAnyPermission("purchase_orders.manage", "finance.create_payment_out");
const canDeletePayments = requireAnyPermission("purchase_orders.manage", "finance.delete_payment");

router.get("/:id/payments", canView, canViewPayments, controller.listPayments);
router.post("/:id/payments", canManage, canRecordPayments, controller.recordPayment);
router.delete("/:id/payments/:paymentId", canManage, canDeletePayments, controller.deletePayment);

export default router;