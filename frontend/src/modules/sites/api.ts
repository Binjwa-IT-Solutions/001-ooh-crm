import { api } from "@/shared/api/client";

import type {
  CreateSiteData,
  Site,
  SiteFilters,
  UpdateSiteData,
} from "./types";

interface SitesResponse {
  success: boolean;
  count?: number;
  data: Site[];
  message?: string;
}

interface SiteResponse {
  success: boolean;
  data: Site;
  message?: string;
}

function buildQuery(filters: SiteFilters): string {
  const params = new URLSearchParams();

  if (filters.search?.trim()) {
    params.set(
      "search",
      filters.search.trim()
    );
  }

  if (filters.state?.trim()) {
    params.set(
      "state",
      filters.state.trim()
    );
  }

  if (filters.city?.trim()) {
    params.set(
      "city",
      filters.city.trim()
    );
  }

  if (filters.vendorName?.trim()) {
    params.set(
      "vendorName",
      filters.vendorName.trim()
    );
  }

  if (filters.salesPersonName?.trim()) {
    params.set(
      "salesPersonName",
      filters.salesPersonName.trim()
    );
  }

  if (filters.mediaType) {
    params.set(
      "mediaType",
      filters.mediaType
    );
  }

  if (filters.availability) {
    params.set(
      "availability",
      filters.availability
    );
  }

  if (filters.status) {
    params.set(
      "status",
      filters.status
    );
  }

  const query = params.toString();

  return query ? `?${query}` : "";
}

export async function getSites(
  filters: SiteFilters = {}
): Promise<Site[]> {
  const result =
    await api.get<SitesResponse>(
      `/api/sites${buildQuery(filters)}`
    );

  return result.data || [];
}

export async function getSite(
  id: string
): Promise<Site> {
  const result =
    await api.get<SiteResponse>(
      `/api/sites/${id}`
    );

  return result.data;
}

export async function createSite(
  data: CreateSiteData
): Promise<Site> {
  const result =
    await api.post<SiteResponse>(
      "/api/sites",
      data
    );

  return result.data;
}

export async function updateSite(
  id: string,
  data: UpdateSiteData
): Promise<Site> {
  const result =
    await api.patch<SiteResponse>(
      `/api/sites/${id}`,
      data
    );

  return result.data;
}

export interface AtrTeamRow {
  userId: string;
  name: string;
  role: string;
  managerUserId: string | null;
  managerName: string | null;
  /** In the chosen date range. */
  atrs: number;
  vendors: number;
  /** Today, whatever the range. */
  todayAtrs: number;
  todayVendors: number;
  lastAtrAt: string | null;
}

export interface AtrTeamResponse {
  rows: AtrTeamRow[];
  /** Operations Managers to filter by (Admin / General Manager only). */
  managers: Array<{ userId: string; name: string }>;
  scope: "all" | "team" | "own";
}

/** Operation ATRs filled + vendors created per person (server scopes to own / team / all). */
export async function getAtrTeam(query: {
  from?: string;
  to?: string;
  teamOf?: string;
} = {}): Promise<AtrTeamResponse> {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v) params.set(k, v);
  const qs = params.toString();
  const result = await api.get<{ success: boolean; data: AtrTeamResponse }>(
    `/api/sites/team${qs ? `?${qs}` : ""}`
  );
  return result.data;
}

export interface SalesPersonOption {
  id: string;
  fullName: string;
  designation: string;
  employeeCode: string;
}

/** Active employees in the Sales department, for the "Sales Person Name" dropdown. */
export async function getSalesPeople(): Promise<SalesPersonOption[]> {
  const result = await api.get<{ success: boolean; data: SalesPersonOption[] }>(
    "/api/sites/options/sales-people"
  );
  return result.data || [];
}

export async function importSites(
  csv: string
) {
  return api.post<{
    success: boolean;
    message: string;
    count?: number;
  }>("/api/sites/import", { csv });
}

export async function bulkImport(
  payload: CreateSiteData[]
) {
  try {
    return await api.post<{
      imported: number;
      errors: string[];
    }>("/api/sites/bulk", {
      items: payload,
    });
  } catch (error) {
    return {
      imported: 0,
      errors: [
        error instanceof Error
          ? error.message
          : "Failed to import",
      ],
    };
  }
}

export const sitesApi = {
  getSites,
  getSite,
  createSite,
  updateSite,
  importSites,
  bulkImport,
};