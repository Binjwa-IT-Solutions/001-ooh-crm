import { api } from '../../shared/api/client';
import {
  Lead,
  LeadFormValues,
  LeadListQuery,
  LeadListResponse,
  ActivityItem,
  LeadStatus,
  LogCallValues,
  ContactOutcome,
} from './types';

function buildQuery(query: LeadListQuery): string {
  const params = new URLSearchParams();

  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') {
      continue;
    }
    params.set(key, String(value));
  }

  const queryString = params.toString();
  return queryString ? `?${queryString}` : '';
}

function toPayload(values: LeadFormValues): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    companyName: values.companyName.trim(),
    contactPerson: values.contactPerson.trim(),
    mobile: values.mobile.trim(),
  };

  if (values.designation && values.designation.trim() !== '') {
    payload.designation = values.designation.trim();
  }
  if (values.secondaryContactPerson && values.secondaryContactPerson.trim() !== '') {
    payload.secondaryContactPerson = values.secondaryContactPerson.trim();
  }
  if (values.secondaryDesignation && values.secondaryDesignation.trim() !== '') {
    payload.secondaryDesignation = values.secondaryDesignation.trim();
  }
  if (values.secondaryMobile && values.secondaryMobile.trim() !== '') {
    payload.secondaryMobile = values.secondaryMobile.trim();
  }
  if (values.companyAddress && values.companyAddress.trim() !== '') {
    payload.companyAddress = values.companyAddress.trim();
  }
  if (values.companyLocation && values.companyLocation.trim() !== '') {
    payload.companyLocation = values.companyLocation.trim();
  }
  if (values.email && values.email.trim() !== '') {
    payload.email = values.email.trim();
  }
  if (values.city && values.city.trim() !== '') {
    payload.city = values.city.trim();
  }

  return payload;
}

export const leadsApi = {
  list: (query: LeadListQuery = {}) =>
    api.get<LeadListResponse>(`/api/leads${buildQuery(query)}`),

  getLeads: (query: LeadListQuery = {}) =>
    api.get<LeadListResponse>(`/api/leads${buildQuery(query)}`),

  getUnclaimed: (query: LeadListQuery = {}) =>
    api.get<LeadListResponse>(`/api/leads?unassigned=true${buildQuery(query).replace('?', '&')}`),

  getById: (id: string) =>
    api.get<Lead>(`/api/leads/${id}`),

  getLead: (id: string) =>
    api.get<Lead>(`/api/leads/${id}`),

  create: (values: LeadFormValues) =>
    api.post<Lead>('/api/leads', toPayload(values)),

  createLead: (data: any) =>
    api.post<Lead>('/api/leads', data),

  updateLead: (id: string, data: any) =>
    api.patch<Lead>(`/api/leads/${id}`, data),

  changeStatus: (id: string, data: { status: LeadStatus; lostReason?: string; qualification?: any }) =>
    api.patch<Lead>(`/api/leads/${id}/status`, data),

  setContactOutcome: (id: string, data: { outcome: ContactOutcome; remark?: string }) =>
    api.patch<Lead>(`/api/leads/${id}/contact-outcome`, data),

  updateContactRemark: (id: string, remark: string) =>
    api.patch<Lead>(`/api/leads/${id}/contact-remark`, { remark }),

  claim: (id: string) =>
    api.post<Lead>(`/api/leads/${id}/claim`),

  claimLead: (id: string) =>
    api.post<Lead>(`/api/leads/${id}/claim`),

  qualifyLead: (id: string, data: any) =>
    api.patch<Lead>(`/api/leads/${id}/qualify`, data),

  logCall: (id: string, values: LogCallValues) =>
    api.post<Lead>(`/api/leads/${id}/log-call`, values),

  logFollowUp: (id: string, values: LogCallValues) =>
    api.post<Lead>(`/api/leads/${id}/follow-up`, values),

  managerApprove: (id: string, values: { approved: boolean; remarks?: string }) =>
    api.post<Lead>(`/api/leads/${id}/approve`, values),

  getActivity: (id: string) =>
    api.get<{ activities: ActivityItem[] }>(`/api/leads/${id}/activity`),

  listAgents: () =>
    api.get<{ agents: { _id: string; name: string; email: string; role: string }[] }>('/api/leads/agents'),

  /** Sales Manager: the people whose leads show under "Team Leads". */
  listTeamMembers: () =>
    api.get<{ members: { _id: string; name: string; email: string; role: string; status: string }[] }>('/api/leads/team-members'),

  getCities: () =>
    api.get<{ data: string[] }>('/api/leads/cities'),

  getStats: () =>
    api.get<{
      totalActive: number;
      overdueCount: number;
      unclaimedCount: number;
      wonCount: number;
      wonRevenue: number;
      stageCounts?: Record<string, number>;
      todayFollowUpsCount?: number;
      topCities?: Array<{ city: string; count: number }>;
      targetRevenue?: number;
    }>('/api/leads/stats'),

  uploadDocument: (id: string, formData: FormData) =>
    api.post<Lead>(`/api/leads/${id}/documents`, formData),

  deleteDocument: (id: string, docId: string) =>
    api.delete<Lead>(`/api/leads/${id}/documents/${docId}`),
};

