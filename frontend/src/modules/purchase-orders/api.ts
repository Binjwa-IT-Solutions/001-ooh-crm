import { api } from "@/shared/api/client";

import type {
  ConvertToPurchaseInvoiceInput,
  POPayment,
  PurchaseOrder,
  RecordPOPaymentInput,
  CampaignOption,
  PurchaseOrderFilters,
  PurchaseOrderFormData,
  PurchaseOrderResponse,
  PurchaseOrdersResponse,
  VendorOption,
} from "./types";

/**
 * Get all purchase orders with optional search and filters
 */
export async function getPurchaseOrders(
  filters?: PurchaseOrderFilters,
): Promise<PurchaseOrdersResponse> {
  const params = new URLSearchParams();

  if (filters?.search?.trim()) {
    params.set("search", filters.search.trim());
  }

  if (filters?.status?.trim()) {
    params.set("status", filters.status.trim());
  }

  if (filters?.campaignId?.trim()) {
    params.set("campaignId", filters.campaignId.trim());
  }

  if (filters?.vendorId?.trim()) {
    params.set("vendorId", filters.vendorId.trim());
  }

  if (filters?.documentType) {
    params.set("documentType", filters.documentType);
  }

  const queryString = params.toString();
  const url = queryString
    ? `/api/purchase-orders?${queryString}`
    : "/api/purchase-orders";

  return api.get<PurchaseOrdersResponse>(url);
}

/**
 * Get available campaigns for Purchase Order selection
 */
export async function getCampaignOptionsForPO(): Promise<{
  success: boolean;
  data: CampaignOption[];
}> {
  return api.get<{
    success: boolean;
    data: CampaignOption[];
  }>("/api/purchase-orders/campaign-options");
}

/**
 * Get available vendors for Purchase Order selection
 */
export async function getVendorOptionsForPO(): Promise<{
  success: boolean;
  data: VendorOption[];
}> {
  return api.get<{
    success: boolean;
    data: VendorOption[];
  }>("/api/purchase-orders/vendor-options");
}

/**
 * "Add vendor" from the PO form (works with finance.manage as well as vendors.manage).
 */
export async function createVendorForPO(
  data: Record<string, unknown>,
): Promise<{ success: boolean; data: { _id: string; name: string; state?: string; citiesServed?: string[]; gstNumber?: string } }> {
  return api.post("/api/purchase-orders/vendors", data);
}

export async function uploadVendorDocumentsForPO(
  id: string,
  files: Array<{ file: File; type: string }>,
) {
  for (let i = 0; i < files.length; i += 10) {
    const form = new FormData();
    for (const { file, type } of files.slice(i, i + 10)) {
      form.append("files", file);
      form.append("types", type);
    }
    await api.post(`/api/purchase-orders/vendors/${id}/documents`, form);
  }
}

/**
 * Get single purchase order
 */
export async function getPurchaseOrder(
  id: string,
): Promise<PurchaseOrderResponse> {
  return api.get<PurchaseOrderResponse>(
    `/api/purchase-orders/${id}`,
  );
}

/**
 * Create purchase order
 */
export async function createPurchaseOrder(
  data: PurchaseOrderFormData,
): Promise<PurchaseOrderResponse> {
  return api.post<PurchaseOrderResponse>(
    "/api/purchase-orders",
    data,
  );
}

/**
 * Update purchase order
 */
export async function updatePurchaseOrder(
  id: string,
  data: Partial<PurchaseOrderFormData>,
): Promise<PurchaseOrderResponse> {
  return api.patch<PurchaseOrderResponse>(
    `/api/purchase-orders/${id}`,
    data,
  );
}

/**
 * Issue purchase order
 */
export async function issuePurchaseOrder(
  id: string,
): Promise<PurchaseOrderResponse> {
  return api.post<PurchaseOrderResponse>(
    `/api/purchase-orders/${id}/issue`,
  );
}

/**
 * Cancel purchase order
 */
/** Soft delete (Finance), like deleting a Sales / Proforma Invoice. Refused while it has vendor payments. */
export async function deletePurchaseOrder(id: string) {
  return api.delete<{ success: boolean; message?: string }>(`/api/purchase-orders/${id}`);
}

/** A new Draft copy with its own number (like Duplicate on Sales Invoices). */
export async function duplicatePurchaseOrder(id: string): Promise<PurchaseOrderResponse> {
  return api.post<PurchaseOrderResponse>(`/api/purchase-orders/${id}/duplicate`, {});
}

export async function cancelPurchaseOrder(
  id: string,
): Promise<PurchaseOrderResponse> {
  return api.post<PurchaseOrderResponse>(
    `/api/purchase-orders/${id}/cancel`,
  );
}

/**
 * Convert an issued PO into a Purchase Invoice (in place; payments stay with it).
 */
export async function convertToPurchaseInvoice(
  id: string,
  data: ConvertToPurchaseInvoiceInput = {},
): Promise<PurchaseOrderResponse> {
  return api.post<PurchaseOrderResponse>(`/api/purchase-orders/${id}/convert`, data);
}

/**
 * Update payment and invoice tracking (Step 5)
 */
export async function updatePurchaseOrderPayment(
  id: string,
  data: Record<string, any>,
): Promise<PurchaseOrderResponse> {
  return api.patch<PurchaseOrderResponse>(
    `/api/purchase-orders/${id}/payment`,
    data,
  );
}

/* Payments to the vendor — saved as Vendor Payments linked to the PO. Rupees. */

export async function getPurchaseOrderPayments(id: string) {
  return api.get<{ success: boolean; data: POPayment[] }>(`/api/purchase-orders/${id}/payments`);
}

export async function recordPurchaseOrderPayment(id: string, data: RecordPOPaymentInput) {
  return api.post<{ success: boolean; data: { order: PurchaseOrder; payments: POPayment[] } }>(
    `/api/purchase-orders/${id}/payments`,
    data,
  );
}

export async function deletePurchaseOrderPayment(id: string, paymentId: string) {
  return api.delete<{ success: boolean; data: { order: PurchaseOrder; payments: POPayment[] } }>(
    `/api/purchase-orders/${id}/payments/${paymentId}`,
  );
}

export const purchaseOrdersApi = {
  list: getPurchaseOrders,
  get: getPurchaseOrder,
  create: createPurchaseOrder,
  update: updatePurchaseOrder,
  issue: issuePurchaseOrder,
  cancel: cancelPurchaseOrder,
  updatePayment: updatePurchaseOrderPayment,
  campaignOptions: getCampaignOptionsForPO,
  vendorOptions: getVendorOptionsForPO,
  updateStatus: async (id: string, status: "Issued" | "Accepted" | "Cancelled") => {
    if (status === "Issued") return issuePurchaseOrder(id);
    if (status === "Cancelled") return cancelPurchaseOrder(id);
    return updatePurchaseOrder(id, { status } as any);
  },
  downloadPDF: async (id: string) => {
    const token = typeof window !== "undefined" ? localStorage.getItem("mo.accessToken") : "";
    const res = await fetch(`/api/purchase-orders/${id}/pdf`, {
      headers: {
        Authorization: token ? `Bearer ${token}` : "",
      },
    });
    if (!res.ok) throw new Error("Failed to download PO PDF");
    return res.blob();
  },
};
