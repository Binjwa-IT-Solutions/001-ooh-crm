import { api } from '../../shared/api/client';

/** One "Log Follow-up / Action (ATR)" record, as listed on the Sales ATR page. */
export interface SalesAtrItem {
  leadId: string;
  companyName: string;
  contactPerson: string;
  mobile: string;
  leadStatus: string;
  followUpType: string;
  reason: string;
  contactedPerson: string;
  remarks: string;
  nextActionDate: string | null;
  delayResponsibility: string;
  durationSec: number | null;
  loggedAt: string;
  userId: string | null;
  userName: string;
}

export interface SalesAtrResponse {
  items: SalesAtrItem[];
  total: number;
  page: number;
  limit: number;
  byType: Record<string, number>;
  /** Distinct leads touched by these ATRs. */
  leadsCovered: number;
  /** ATRs that set a next action date. */
  nextActionsSet: number;
  /** What the server let this viewer see: own, own + direct reports, or everyone. */
  scope: 'own' | 'team' | 'all';
}

export interface SalesAtrQuery {
  from?: string;
  to?: string;
  userId?: string;
  followUpType?: string;
  search?: string;
  page?: number;
  limit?: number;
}

export interface SalesAtrTeamRow {
  userId: string;
  name: string;
  role: string;
  managerUserId: string | null;
  managerName: string | null;
  /** In the chosen date range. */
  atrs: number;
  /** Today, whatever the range. */
  today: number;
  leadsCovered: number;
  lastLoggedAt: string | null;
}

export interface SalesAtrTeamResponse {
  rows: SalesAtrTeamRow[];
  /** Sales Managers to filter by (Admin / General Manager only). */
  managers: Array<{ userId: string; name: string }>;
  scope: 'team' | 'all';
}

function qs(query: object) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== '' && v !== null) p.set(k, String(v));
  }
  const s = p.toString();
  return s ? `?${s}` : '';
}

export const salesAtrApi = {
  list: (query: SalesAtrQuery = {}) => api.get<SalesAtrResponse>(`/api/leads/sales-atrs${qs(query)}`),
  team: (query: { from?: string; to?: string; teamOf?: string } = {}) =>
    api.get<SalesAtrTeamResponse>(`/api/leads/sales-atrs/team${qs(query)}`),
};
