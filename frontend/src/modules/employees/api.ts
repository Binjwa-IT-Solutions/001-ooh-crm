import { api } from '@/shared/api/client';

import type {
  Employee,
  EmployeeFormValues,
  EmployeeListQuery,
  EmployeeListResponse,
  ManagerOption,
  TeamLeadOptions,
  MemberCrmSummaryResponse,
  TeamHierarchyResponse,
} from './types';

export interface DeletedEmployee {
  id: string;
  fullName: string;
  employeeCode: string;
  designation: string;
  department: string;
  workEmail: string;
  deletedAt: string | null;
  purgeAt: string | null;
  daysLeft: number;
  deletedByName: string | null;
}

export interface WorkSummary {
  openLeads: number;
  closedLeads: number;
  openQuotations: number;
  activeCampaigns: number;
  openMarketingTasks: number;
  openMarketingLeads: number;
  directReports: number;
  totalOpen: number;
}

export interface TransferTarget {
  id: string;
  fullName: string;
  designation: string;
  employeeCode: string;
  department: string | null;
  role: string;
}

export interface TransferWorkResult {
  toEmployeeId: string;
  toName: string;
  leads: number;
  quotations: number;
  campaigns: number;
  marketingTasks: number;
  marketingLeads: number;
  directReports: number;
}

export interface DeletedEmployeesResponse {
  items: DeletedEmployee[];
  retentionDays: number;
}

/**
 * REFERENCE MODULE — the API layer.
 *
 * Every network call a module makes lives in one file like this. Components
 * call these functions; they never touch `fetch` or build URLs themselves.
 */

function buildQuery(query: EmployeeListQuery): string {
  const params = new URLSearchParams();

  for (const [key, value] of Object.entries(query)) {
    // Empty filters are omitted rather than sent as blank strings — the server
    // validates the enum, and "" is not a valid department.
    if (value === undefined || value === null || value === '') continue;
    params.set(key, String(value));
  }

  const queryString = params.toString();
  return queryString ? `?${queryString}` : '';
}

/**
 * Turns the form's strings into the JSON the API expects: blanks dropped, money
 * converted from rupees, ids left as strings.
 */
function toPayload(values: EmployeeFormValues): Record<string, unknown> {
  const payload: Record<string, unknown> = {};

  if (values.fullName?.trim()) payload.fullName = values.fullName.trim();
  if (values.workEmail?.trim()) payload.workEmail = values.workEmail.trim();
  if (values.mobile?.trim()) payload.mobile = values.mobile.trim();
  if (values.workLocation?.trim()) payload.workLocation = values.workLocation.trim();
  if (values.status) payload.status = values.status;
  if (values.department) payload.department = values.department;
  if (values.designation?.trim()) payload.designation = values.designation.trim();
  if (values.employmentType) payload.employmentType = values.employmentType;
  if (values.dateOfJoining?.trim()) payload.dateOfJoining = values.dateOfJoining.trim();

  const optional: Array<[string, string | undefined]> = [
    ['personalEmail', values.personalEmail],
    ['personalMobile', values.personalMobile],
    ['personalMobile', values.personalMobile],
    ['dateOfBirth', values.dateOfBirth],
    ['dateOfExit', values.dateOfExit],
    ['reportingManagerId', values.reportingManagerId],
    ['panNumber', values.panNumber],
    ['aadhaarNumber', values.aadhaarNumber],
    ['bankAccountNumber', values.bankAccountNumber],
    ['ifsc', values.ifsc],
    ['address', values.address],
  ];

  for (const [key, value] of optional) {
    if (value && value.trim() !== '') payload[key] = value.trim();
  }

  // Team Lead: the executives on their team (an empty list clears the team).
  if (values.loginRole === 'sales_team_lead' && values.teamMemberIds) {
    payload.teamMemberIds = values.teamMemberIds;
  }

  // The user types rupees; the API's validator converts to integer paise.
  if (values.annualCtcRupees && values.annualCtcRupees.trim() !== '') {
    payload.annualCtc = Number(values.annualCtcRupees);
  }

  const emergency = {
    name: values.emergencyContactName?.trim() || '',
    relationship: values.emergencyContactRelationship?.trim() || '',
    mobile: values.emergencyContactMobile?.trim() || '',
  };
  if (emergency.name || emergency.relationship || emergency.mobile) {
    payload.emergencyContact = emergency;
  }

  // Probation: always sent, so unticking the box on edit ends probation.
  // Forms that don't carry the field (undefined) leave it alone.
  if (typeof values.onProbation === 'boolean') {
    payload.onProbation = values.onProbation;
    if (values.onProbation && values.probationMonths?.trim()) {
      payload.probationMonths = Number(values.probationMonths);
    }
  }

  // Internship: same idea — unticking it on edit ends the internship.
  if (typeof values.onInternship === 'boolean') {
    payload.onInternship = values.onInternship;
    if (values.onInternship && values.internshipMonths?.trim()) {
      payload.internshipMonths = Number(values.internshipMonths);
    }
  }

  return payload;
}

/**
 * Only the fields an employee may set on their own record. The server accepts
 * nothing else on PATCH /me, so sending HR fields would be silently dropped.
 */
export type SelfProfileValues = Pick<
  EmployeeFormValues,
  | 'fullName'
  | 'mobile'
  | 'personalMobile'
  | 'personalEmail'
  | 'dateOfBirth'
  | 'workLocation'
  | 'panNumber'
  | 'aadhaarNumber'
  | 'bankAccountNumber'
  | 'ifsc'
  | 'emergencyContactName'
  | 'emergencyContactRelationship'
  | 'emergencyContactMobile'
  | 'address'
>;

function toSelfPayload(values: SelfProfileValues): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  const fields: Array<[string, string | undefined]> = [
    ['fullName', values.fullName],
    ['mobile', values.mobile],
    ['personalEmail', values.personalEmail],
    ['dateOfBirth', values.dateOfBirth],
    ['workLocation', values.workLocation],
    ['panNumber', values.panNumber],
    ['aadhaarNumber', values.aadhaarNumber],
    ['bankAccountNumber', values.bankAccountNumber],
    ['ifsc', values.ifsc],
    ['address', values.address],
  ];
  for (const [key, value] of fields) {
    if (value && value.trim() !== '') payload[key] = value.trim();
  }

  const emergency = {
    name: values.emergencyContactName?.trim() || '',
    relationship: values.emergencyContactRelationship?.trim() || '',
    mobile: values.emergencyContactMobile?.trim() || '',
  };
  if (emergency.name || emergency.relationship || emergency.mobile) {
    payload.emergencyContact = emergency;
  }

  return payload;
}

export const employeesApi = {
  list: (query: EmployeeListQuery = {}) =>
    api.get<EmployeeListResponse>(`/api/employees${buildQuery(query)}`),

  getById: (id: string) =>
    api.get<{ employee: Employee }>(`/api/employees/${id}`).then((res) => res.employee),

  getMine: () => api.get<{ employee: Employee }>('/api/employees/me').then((res) => res.employee),

  directReports: (id: string) =>
    api.get<{ employees: Employee[] }>(`/api/employees/${id}/reports`).then((res) => res.employees),

  managerOptions: () =>
    api.get<{ options: ManagerOption[] }>('/api/employees/manager-options').then((r) => r.options),

  teamLeadOptions: (teamLeadId?: string) =>
    api.get<TeamLeadOptions>(
      `/api/employees/team-lead-options${teamLeadId ? `?teamLeadId=${encodeURIComponent(teamLeadId)}` : ''}`,
    ),

  teams: (managerId?: string) => {
    const q = managerId ? `?managerId=${encodeURIComponent(managerId)}` : '';
    return api.get<TeamHierarchyResponse>(`/api/employees/teams${q}`);
  },

  createTeam: (payload: { name: string; description?: string; managerId?: string }) =>
    api.post<{ message: string; team: any }>('/api/employees/teams', payload).then((res) => res.team),

  updateTeam: (teamId: string, payload: { name?: string; description?: string }) =>
    api.patch<{ message: string; team: any }>(`/api/employees/teams/${teamId}`, payload).then((res) => res.team),

  deleteTeam: (teamId: string) =>
    api.delete<{ success: boolean; message: string }>(`/api/employees/teams/${teamId}`),

  addMemberToTeam: (teamId: string, employeeId: string) =>
    api.post<{ message: string; team: any }>(`/api/employees/teams/${teamId}/members`, { employeeId }).then((res) => res.team),

  removeMemberFromTeam: (teamId: string, employeeId: string) =>
    api.delete<{ message: string; team: any }>(`/api/employees/teams/${teamId}/members/${employeeId}`).then((res) => res.team),

  reassignTeamMember: (payload: { sourceTeamId: string; targetTeamId: string; employeeId: string }) =>
    api.post<{ message: string }>('/api/employees/teams/reassign', payload),

  updateTeamName: (teamName: string, managerId?: string) =>
    api.patch<{ message: string; managerId: string; teamName: string }>('/api/employees/teams/name', {
      teamName,
      managerId,
    }),

  assignMember: (employeeId: string, managerId?: string | null) =>
    api
      .post<{ message: string; employee: Employee }>('/api/employees/teams/members', {
        employeeId,
        managerId,
      })
      .then((res) => res.employee),

  removeMember: (employeeId: string) =>
    api
      .delete<{ message: string; employee: Employee }>(`/api/employees/teams/members/${employeeId}`)
      .then((res) => res.employee),

  getMemberCrmSummary: (employeeId: string) =>
    api.get<MemberCrmSummaryResponse>(`/api/employees/${employeeId}/crm-summary`),

  assignManager: (employeeId: string, reportingManagerId: string | null) =>
    api
      .post<{ message: string; employee: Employee }>('/api/employees/teams/members', {
        employeeId,
        managerId: reportingManagerId ? reportingManagerId : null,
      })
      .then((res) => res.employee),

  /** Creates the employee and, when `createLogin` is ticked, their login account in the same call. */
  create: (values: EmployeeFormValues) =>
    api
      .post<{ employee: Employee }>('/api/employees', {
        ...toPayload(values),
        ...(values.createLogin ? { login: { role: values.loginRole, password: values.loginPassword } } : {}),
      })
      .then((res) => res.employee),

  /** HR / admin / GM: end someone's internship (they become Full-time unless another type is given). */
  endInternship: (id: string, data: { note?: string; employmentType?: 'Full-time' | 'Part-time' | 'Contract' } = {}) =>
    api
      .post<{ employee: Employee }>(`/api/employees/${id}/end-internship`, data)
      .then((res) => res.employee),

  /** HR / admin: end someone's probation now (confirm them). */
  endProbation: (id: string, note?: string) =>
    api
      .post<{ employee: Employee }>(`/api/employees/${id}/end-probation`, { note })
      .then((res) => res.employee),

  /**
   * One save for the whole person. `loginRole` is sent only when it changed;
   * the server copies name, email and status onto their login itself.
   */
  update: (id: string, values: EmployeeFormValues, loginRole?: string) =>
    api
      .patch<{ employee: Employee }>(`/api/employees/${id}`, {
        ...toPayload(values),
        ...(loginRole ? { loginRole } : {}),
      })
      .then((res) => res.employee),

  /** Give an employee with no login access to the CRM. */
  grantLogin: (id: string, role: string, password: string) =>
    api
      .post<{ employee: Employee }>(`/api/employees/${id}/login`, { role, password })
      .then((res) => res.employee),

  updateMine: (values: SelfProfileValues) =>
    api
      .patch<{ employee: Employee }>('/api/employees/me', toSelfPayload(values))
      .then((res) => res.employee),

  /** Inactive + login off. The employee stays in the list. */
  deactivate: (id: string) => api.post<{ id: string }>(`/api/employees/${id}/deactivate`),

  /** What this person currently holds (leads, quotations, tasks, reports). */
  workSummary: (id: string) =>
    api.get<{ summary: WorkSummary }>(`/api/employees/${id}/work-summary`).then((r) => r.summary),

  /** Who may receive this person's work: Admin, GM, or the same department. */
  transferTargets: (id: string) =>
    api
      .get<{ targets: TransferTarget[] }>(`/api/employees/${id}/transfer-targets`)
      .then((r) => r.targets),

  /** Hand this person's work to another active employee. */
  transferWork: (id: string, toEmployeeId: string, includeClosedLeads: boolean) =>
    api
      .post<{ result: TransferWorkResult }>(`/api/employees/${id}/transfer-work`, {
        toEmployeeId,
        includeClosedLeads,
      })
      .then((r) => r.result),

  /** Active again, login switched back on. */
  activate: (id: string) => api.post<{ id: string }>(`/api/employees/${id}/activate`),

  /** Move a deactivated employee to the trash (restorable until purgeAt). */
  remove: (id: string) => api.delete<{ id: string; purgeAt: string }>(`/api/employees/${id}`),

  listDeleted: () => api.get<DeletedEmployeesResponse>('/api/employees/deleted'),

  /** Back to the list, still Inactive — activation is manual. */
  restore: (id: string) => api.post<{ id: string }>(`/api/employees/${id}/restore`),

  uploadDocument: (id: string, file: File, title?: string) => {
    const formData = new FormData();
    formData.append('file', file);
    if (title) formData.append('title', title);
    return api
      .post<{ message: string; employee: Employee }>(`/api/employees/${id}/documents`, formData)
      .then((res) => res.employee);
  },

  deleteDocument: (id: string, docId: string) =>
    api
      .delete<{ message: string; employee: Employee }>(`/api/employees/${id}/documents/${docId}`)
      .then((res) => res.employee),
};

