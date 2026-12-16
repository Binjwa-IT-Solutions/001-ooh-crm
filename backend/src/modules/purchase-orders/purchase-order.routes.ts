import { Router, type NextFunction, type Request, type Response } from "express";

import { requireAuth } from "../../core/auth/auth-middleware.js";
import { ForbiddenError } from "../../core/errors/index.js";
import { requireAnyPermission, roleHasPermission } from "../../core/rbac/index.js";
import { PurchaseOrder } from "./purchase-order.model.js";
import { uploadMany } from "../../core/files/index.js";
import { VENDOR_DOCUMENT_MIME_TYPES } from "../vendors/vendor.routes.js";
import * as controller from "./purchase-order.controller.js";

const uploadVendorDocuments = uploadMany("files", 10, VENDOR_DOCUMENT_MIME_TYPES);

// Finance builds POs from the Invoices page (Purchase Orders tab) without the PO module itself.
const canView = requireAnyPermission("purchase_orders.view", "finance.view");
const canManage = requireAnyPermission("purchase_orders.manage", "finance.manage");

/*
 * Purchase Invoices are Finance's: purchase_orders.manage (e.g. the Operations Manager) may
 * create and run Purchase Orders, but creating, editing, issuing or cancelling a Purchase
 * Invoice, and converting a PO into one, needs finance.manage.
 */
const canConvert = requireAnyPermission("finance.manage");

function forbidUnlessFinance(req: Request): ForbiddenError | null {
  const role = req.ctx?.user?.role ?? "";
  return roleHasPermission(role, "finance.manage")
    ? null
    : new ForbiddenError("Only Finance can create or change Purchase Invoices.");
}

/** On create: a direct Purchase Invoice (documentType in the body). */
function guardPurchaseInvoiceCreate(req: Request, _res: Response, next: NextFunction) {
  next(req.body?.documentType === "purchase_invoice" ? forbidUnlessFinance(req) ?? undefined : undefined);
}

/** On update / issue / cancel: the document at :id is (or would become) a Purchase Invoice. */
async function guardPurchaseInvoiceDoc(req: Request, _res: Response, next: NextFunction) {
  try {
    const denied = forbidUnlessFinance(req);
    if (!denied) {
      next();
      return;
    }
    if (req.body?.documentType === "purchase_invoice") {
      next(denied);
      return;
    }
    const doc = await PurchaseOrder.findById(String(req.params.id)).select("documentType").lean();
    next(doc?.documentType === "purchase_invoice" ? forbidUnlessFinance(req) ?? undefined : undefined);
  } catch (error) {
    next(error);
  }
}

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
  guardPurchaseInvoiceCreate,
  controller.create,
);

router.patch(
  "/:id",
  canManage,
  guardPurchaseInvoiceDoc,
  controller.update,
);

router.post(
  "/:id/issue",
  canManage,
  guardPurchaseInvoiceDoc,
  controller.issue,
);

router.post(
  "/:id/cancel",
  canManage,
  guardPurchaseInvoiceDoc,
  controller.cancel,
);

/* Duplicate → a new Draft copy. Copying a Purchase Invoice needs finance.manage (like creating one). */
router.post(
  "/:id/duplicate",
  canManage,
  guardPurchaseInvoiceDoc,
  controller.duplicate,
);

/* Delete (soft), like deleting a Sales / Proforma Invoice: Finance (finance.delete_payment). */
router.delete(
  "/:id",
  requireAnyPermission("finance.delete_payment"),
  controller.remove,
);

/* Purchase Order → Purchase Invoice (in place, like Proforma → Sales Invoice) */
router.post(
  "/:id/convert",
  canConvert,
  controller.convertToPurchaseInvoice,
);

/* Payments to the vendor (saved as Vendor Payments linked to the PO): Finance's job. */
const canViewPayments = requireAnyPermission("purchase_orders.view", "finance.view_payments");
const canRecordPayments = requireAnyPermission("finance.create_payment_out");
const canDeletePayments = requireAnyPermission("finance.delete_payment");

router.get("/:id/payments", canView, canViewPayments, controller.listPayments);
router.post("/:id/payments", canRecordPayments, controller.recordPayment);
router.delete("/:id/payments/:paymentId", canDeletePayments, controller.deletePayment);

export default router;