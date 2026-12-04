import type {
  PendingVendorFile,
  VendorFormData,
  VendorResponse,
  VendorSitesResponse,
  VendorsResponse,
} from "./types";

import { api } from "@/shared/api/client";

export interface VendorFilters {
  search?: string;
  city?: string;
  status?: "Active" | "Inactive";
  registrationStatus?: "Registered" | "Unregistered" | "Pending";
  vendorType?: "Individual" | "Partnership" | "Company" | "MSME" | "Others";
}

export interface VendorFilterOptionsResponse {
  data: {
    cities: string[];
    registrationStatuses: string[];
    vendorTypes: string[];
    statuses: string[];
  };
}

export async function getVendors(
  filters?: VendorFilters
): Promise<VendorsResponse> {
  const params = new URLSearchParams();

  Object.entries(filters || {}).forEach(([key, value]) => {
    if (value) params.set(key, value);
  });

  const query = params.toString();

  return api.get<VendorsResponse>(
    query ? `/api/vendors?${query}` : "/api/vendors"
  );
}

export async function getVendorFilters() {
  return api.get<VendorFilterOptionsResponse>("/api/vendors/filters");
}

export async function getVendor(id: string) {
  return api.get<VendorResponse>(`/api/vendors/${id}`);
}

export async function createVendor(data: Partial<VendorFormData> | Record<string, unknown>) {
  return api.post<VendorResponse>("/api/vendors", data);
}

export async function updateVendor(
  id: string,
  data: Partial<VendorFormData> | Record<string, unknown>
) {
  return api.patch<VendorResponse>(`/api/vendors/${id}`, data);
}

/** Uploads files to a vendor, 10 per request (the server's limit). */
export async function uploadVendorDocuments(id: string, files: PendingVendorFile[]) {
  let last: VendorResponse | null = null;
  for (let i = 0; i < files.length; i += 10) {
    const form = new FormData();
    for (const { file, type } of files.slice(i, i + 10)) {
      form.append("files", file);
      form.append("types", type);
    }
    last = await api.post<VendorResponse>(`/api/vendors/${id}/documents`, form);
  }
  return last;
}

export async function removeVendorDocument(id: string, documentId: string) {
  return api.delete<VendorResponse>(`/api/vendors/${id}/documents/${documentId}`);
}

export async function deactivateVendor(id: string) {
  return api.patch<VendorResponse>(`/api/vendors/${id}/deactivate`);
}

export async function getVendorSites(id: string) {
  return api.get<VendorSitesResponse>(`/api/vendors/${id}/sites`);
}

export const vendorsApi = {
  getVendors,
};