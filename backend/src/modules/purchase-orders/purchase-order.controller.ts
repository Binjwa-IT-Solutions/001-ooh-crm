import type { Request, Response, NextFunction } from "express";

import {
  createPurchaseOrderSchema,
  updatePurchaseOrderSchema,
  purchaseOrderListQuerySchema,
  recordPOPaymentSchema,
  convertToPurchaseInvoiceSchema,
} from "./purchase-order.validator.js";

import * as purchaseOrderService from "./purchase-order.service.js";

// "Add vendor" from the PO form: the same create / upload as the Vendors page, reachable
// with finance.manage (Finance has no vendors.manage).
export {
  create as createVendor,
  addDocuments as addVendorDocuments,
} from "../vendors/vendor.controller.js";

export async function list(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const query = purchaseOrderListQuerySchema.parse(req.query);
    const data = await purchaseOrderService.listPurchaseOrders(query);

    res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    next(error);
  }
}

export async function campaignOptions(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const data = await purchaseOrderService.listCampaignOptionsForPO();

    res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    next(error);
  }
}

export async function vendorOptions(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const data = await purchaseOrderService.listVendorOptionsForPO();

    res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    next(error);
  }
}

export async function getById(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const data = await purchaseOrderService.getPurchaseOrderById(
      String(req.params.id),
    );

    res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    next(error);
  }
}

export async function create(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const input = createPurchaseOrderSchema.parse(req.body);

    const data = await purchaseOrderService.createPurchaseOrder(
      input,
      req.ctx!,
    );

    res.status(201).json({
      success: true,
      message: "Purchase order created successfully",
      data,
    });
  } catch (error) {
    next(error);
  }
}

export async function update(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const input = updatePurchaseOrderSchema.parse(req.body);

    const data = await purchaseOrderService.updatePurchaseOrder(
      String(req.params.id),
      input,
      req.ctx!,
    );

    res.status(200).json({
      success: true,
      message: "Purchase order updated successfully",
      data,
    });
  } catch (error) {
    next(error);
  }
}

export async function issue(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const data = await purchaseOrderService.issuePurchaseOrder(
      String(req.params.id),
      req.ctx!,
    );

    res.status(200).json({
      success: true,
      message: "Purchase order issued successfully",
      data,
    });
  } catch (error) {
    next(error);
  }
}

export async function cancel(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const data = await purchaseOrderService.cancelPurchaseOrder(
      String(req.params.id),
      req.ctx!,
    );

    res.status(200).json({
      success: true,
      message: "Purchase order cancelled successfully",
      data,
    });
  } catch (error) {
    next(error);
  }
}
export async function listPayments(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await purchaseOrderService.listPurchaseOrderPayments(String(req.params.id));
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function recordPayment(req: Request, res: Response, next: NextFunction) {
  try {
    const input = recordPOPaymentSchema.parse(req.body);
    const data = await purchaseOrderService.recordPurchaseOrderPayment(String(req.params.id), input, req.ctx!);
    res.status(201).json({ success: true, message: "Payment recorded", data });
  } catch (error) {
    next(error);
  }
}

export async function deletePayment(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await purchaseOrderService.deletePurchaseOrderPayment(
      String(req.params.id),
      String(req.params.paymentId),
      req.ctx!,
    );
    res.status(200).json({ success: true, message: "Payment removed", data });
  } catch (error) {
    next(error);
  }
}
export async function remove(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await purchaseOrderService.deletePurchaseOrder(String(req.params.id), req.ctx!);
    res.status(200).json({ success: true, message: "Deleted", data });
  } catch (error) {
    next(error);
  }
}

export async function duplicate(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await purchaseOrderService.duplicatePurchaseOrder(String(req.params.id), req.ctx!);
    res.status(201).json({ success: true, message: "Duplicated", data });
  } catch (error) {
    next(error);
  }
}

export async function convertToPurchaseInvoice(req: Request, res: Response, next: NextFunction) {
  try {
    const input = convertToPurchaseInvoiceSchema.parse(req.body ?? {});
    const data = await purchaseOrderService.convertToPurchaseInvoice(String(req.params.id), input, req.ctx!);
    res.status(200).json({
      success: true,
      message: `Converted to Purchase Invoice ${data.purchaseInvoiceNumber}`,
      data,
    });
  } catch (error) {
    next(error);
  }
}