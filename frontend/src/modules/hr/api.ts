import { api } from '@/shared/api/client';
import {
  Attendance,
  type TeamMember,
  BreakRecord,
  LeaveType,
  EmployeeLeaveSummary,
  LeaveRequest,
  LeaveBalance,
  WorkType,
  Holiday,
  Candidate,
  CandidateStatus,
  CandidateListQuery,
  MonthlyRegisterRow,
  AbsenceRow,
  OvertimeRow,
} from './types';

export const attendanceApi = {
  checkIn: async (data: { gps?: { lat: number; lng: number }; workType?: WorkType; deviceInfo?: string }) => {
    const res = await api.post<Attendance>('/api/attendance/check-in', data);
    return res;
  },
  checkOut: async (data: { gps?: { lat: number; lng: number }; breaks?: BreakRecord[] }) => {
    const res = await api.post<Attendance>('/api/attendance/check-out', data);
    return res;
  },
  /** Breaks are saved on the server live, so HR can see who is on break. */
  startBreak: (type: 'Lunch' | 'Tea' | 'Other') =>
    api.post<Attendance>('/api/attendance/break/start', { type }),
  endBreak: () => api.post<Attendance>('/api/attendance/break/end', {}),

  getMyAttendance: async (params?: Record<string, string | number | boolean>) => {
    const qs = params ? new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString() : '';
    const res = await api.get<Attendance[]>(`/api/attendance/me${qs ? `?${qs}` : ''}`, { skipAuth: false });
    return res;
  },
  getMyAttendanceSummary: async (month: number, year: number) => {
    const res = await api.get<{
      records: (Attendance & { regularHours?: number; overtime?: number })[];
      stats: { presentCount: number; absentCount: number; leaveHalfCount: number; totalWorkHours: number; };
    }>(`/api/attendance/me/summary?month=${month}&year=${year}`, { skipAuth: false });
    return res;
  },
  /** HR / admin: punch in for someone whose device isn't working. */
  hrCheckIn: (employeeId: string, data: { date?: string; time?: string; reason?: string } = {}) =>
    api.post<Attendance>(`/api/attendance/employees/${employeeId}/check-in`, data),
  /** HR / admin: punch out for someone — or change the check-out time if already out. */
  hrCheckOut: (employeeId: string, data: { date?: string; time?: string; reason?: string } = {}) =>
    api.post<Attendance>(`/api/attendance/employees/${employeeId}/check-out`, data),
  /** HR / admin: undo a mistaken check-out — the person is still working. */
  hrResume: (employeeId: string, data: { date?: string; reason?: string } = {}) =>
    api.post<Attendance>(`/api/attendance/employees/${employeeId}/resume`, data),
  /** HR / admin: change a check-in time, today or up to 2 days back (Late / Present is recalculated). */
  hrEditCheckInTime: (employeeId: string, data: { date?: string; time: string; reason?: string }) =>
    api.patch<Attendance>(`/api/attendance/employees/${employeeId}/check-in-time`, data),
  /** HR / admin: change a check-out time, today or up to 2 days back (hours, overtime, half-day recalculated). */
  hrEditCheckOutTime: (employeeId: string, data: { date?: string; time: string; reason?: string }) =>
    api.patch<Attendance>(`/api/attendance/employees/${employeeId}/check-out-time`, data),
  /** People on the team attendance screen (department managers: their department only). */
  getTeamMembers: () =>
    api.get<TeamMember[]>('/api/attendance/team/members'),
  getTeamAttendance: async (params?: Record<string, string | number | boolean>) => {
    const qs = params ? new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString() : '';
    const res = await api.get<Attendance[]>(`/api/attendance/team${qs ? `?${qs}` : ''}`, { skipAuth: false });
    return res;
  },
};

export const leaveApi = {
  getLeaveTypes: async () => {
    const res = await api.get<{ leaveTypes: LeaveType[] }>('/api/leave-types?pageSize=100');
    return res.leaveTypes;
  },
  createLeaveType: async (data: Partial<LeaveType>) => {
    const res = await api.post<{ leaveType: LeaveType }>('/api/leave-types', {
      name: data.name,
      ...(data.code ? { code: data.code } : {}), // generated from the name when empty
      quotaPeriod: data.quotaPeriod ?? 'Yearly',
      quotaDays: data.quotaDays ?? 0,
      carryForward: data.carryForward ?? false,
      maxCarryForward: data.maxCarryForward ?? 0,
      carryForwardExpiryMonths: data.carryForwardExpiryMonths ?? null,
      maxBalance: data.maxBalance ?? 0,
      encashable: data.encashable ?? false,
      requiresDocument: data.requiresDocument ?? false,
    });
    return res.leaveType;
  },
  updateLeaveType: async (id: string, data: Partial<LeaveType>) => {
    const res = await api.patch<{ leaveType: LeaveType }>(`/api/leave-types/${id}`, data);
    return res.leaveType;
  },
  deleteLeaveType: async (id: string) => {
    const res = await api.delete<{ message: string; leaveType: LeaveType }>(`/api/leave-types/${id}`);
    return res.leaveType;
  },
  /** Leave & attendance for one employee (profile → Attendance tab). */
  getEmployeeSummary: async (employeeId: string, year = new Date().getFullYear()) =>
    api.get<EmployeeLeaveSummary>(`/api/leave-requests/employee/${employeeId}/summary?year=${year}`),

  getBalance: async (employeeId?: string, year = new Date().getFullYear()) => {
    if (!employeeId) {
      const res = await api.get<{ balances: LeaveBalance[] } | LeaveBalance[]>('/api/leave-requests/balance');
      if (Array.isArray(res)) return res;
      return res.balances ?? [];
    }
    const res = await api.get<{ balances: LeaveBalance[] }>(`/api/employees/${employeeId}/leave-balance?year=${year}`);
    return res.balances;
  },

  applyLeave: async (data: any) => {
    const res = await api.post<LeaveRequest>('/api/leave-requests', data);
    return res;
  },
  getMyRequests: async (status?: string) => {
    const qs = status && status !== 'All' ? `?status=${encodeURIComponent(status)}` : '';
    const res = await api.get<LeaveRequest[]>(`/api/leave-requests/me${qs}`);
    return res;
  },
  getTeamRequests: async (status?: string) => {
    const qs = status && status !== 'All' ? `?status=${encodeURIComponent(status)}` : '';
    const res = await api.get<LeaveRequest[]>(`/api/leave-requests/team${qs}`);
    return res;
  },
  getLeaveById: async (id: string) => {
    const res = await api.get<{ leaveRequest: LeaveRequest }>(`/api/leave-requests/${id}`);
    return res.leaveRequest;
  },
  updateLeave: async (id: string, data: any) => {
    const res = await api.patch<{ message: string; leaveRequest: LeaveRequest }>(`/api/leave-requests/${id}`, data);
    return res.leaveRequest;
  },
  deleteLeave: async (id: string) => {
    const res = await api.delete<{ message: string; leaveRequest: LeaveRequest }>(`/api/leave-requests/${id}`);
    return res;
  },
  approveLeave: async (id: string) => {
    const res = await api.post<LeaveRequest>(`/api/leave-requests/${id}/approve`);
    return res;
  },
  rejectLeave: async (id: string, rejectionReason: string) => {
    const res = await api.post<LeaveRequest>(`/api/leave-requests/${id}/reject`, { status: 'Rejected', rejectionReason });
    return res;
  },
  cancelLeave: async (id: string) => {
    const res = await api.patch<LeaveRequest>(`/api/leave-requests/${id}/cancel`);
    return res;
  },
  getCalendarLeaves: async (year?: number, month?: number) => {
    const params = new URLSearchParams();
    if (year !== undefined) params.set('year', String(year));
    if (month !== undefined) params.set('month', String(month));
    const qs = params.toString() ? `?${params.toString()}` : '';
    const res = await api.get<LeaveRequest[]>(`/api/leave-requests/calendar${qs}`);
    return res;
  },
};

export const holidayApi = {
  getHolidays: async () => {
    const res = await api.get<Holiday[]>('/api/holidays');
    return res;
  },
  createHoliday: async (data: { name: string; date: string; description?: string }) => {
    const res = await api.post<Holiday>('/api/holidays', data);
    return res;
  },
  updateHoliday: async (id: string, data: { name: string; date: string; description?: string }) => {
    const res = await api.put<Holiday>(`/api/holidays/${id}`, data);
    return res;
  },
  deleteHoliday: async (id: string) => {
    const res = await api.delete<{ message: string; holiday: Holiday }>(`/api/holidays/${id}`);
    return res;
  },
};

export const reportsApi = {
  getDailySummary: async (date: string) => {
    return await api.get<Attendance[]>(`/api/reports/attendance/daily?date=${date}`);
  },
  getLateReport: async (fromDate: string, toDate: string) => {
    return await api.get<Attendance[]>(`/api/reports/attendance/late?fromDate=${fromDate}&toDate=${toDate}`);
  },
  getMonthlyRegister: async (fromMonth: number, fromYear: number, toMonth?: number, toYear?: number) => {
    const tm = toMonth ?? fromMonth;
    const ty = toYear ?? fromYear;
    return await api.get<MonthlyRegisterRow[]>(
      `/api/reports/attendance/monthly?fromMonth=${fromMonth}&fromYear=${fromYear}&toMonth=${tm}&toYear=${ty}`
    );
  },
  getAbsenceReport: async (fromDate: string, toDate: string) => {
    return await api.get<AbsenceRow[]>(`/api/reports/attendance/absence?fromDate=${fromDate}&toDate=${toDate}`);
  },
  getOvertimeReport: async (fromMonth: number, fromYear: number, toMonth?: number, toYear?: number, minHours = 0) => {
    const tm = toMonth ?? fromMonth;
    const ty = toYear ?? fromYear;
    return await api.get<OvertimeRow[]>(
      `/api/reports/attendance/overtime?fromMonth=${fromMonth}&fromYear=${fromYear}&toMonth=${tm}&toYear=${ty}&minHours=${minHours}`
    );
  },
  exportReportUrl: (params: Record<string, string | number | undefined>) => {
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '') clean[k] = String(v);
    }
    const qs = new URLSearchParams(clean).toString();
    return `/api/reports/attendance/export${qs ? `?${qs}` : ''}`;
  },
};

export interface ShiftConfig {
  _id?: string;
  department: string;
  startTime: string;
  endTime: string;
  graceMinutes: number;
  halfDayThresholdHours: number;
}

export const shiftConfigsApi = {
  list: async () => {
    return await api.get<ShiftConfig[]>('/api/shift-configs');
  },
  getByDepartment: async (dept: string) => {
    return await api.get<ShiftConfig>(`/api/shift-configs/${dept}`);
  },
  update: async (data: Partial<ShiftConfig> & { department: string }) => {
    return await api.post<ShiftConfig>('/api/shift-configs', data);
  },
};

export const candidatesApi = {
  list: async (query?: CandidateListQuery) => {
    const params = new URLSearchParams();
    if (query) {
      if (query.status) params.set('status', query.status);
      if (query.position) params.set('position', query.position);
      if (query.search) params.set('search', query.search);
      if (query.resume && query.resume !== 'all') params.set('resume', query.resume);
      if (query.startDate) params.set('startDate', query.startDate);
      if (query.endDate) params.set('endDate', query.endDate);
      if (query.page) params.set('page', String(query.page));
      if (query.pageSize) params.set('pageSize', String(query.pageSize));
      if (query.sortBy) params.set('sortBy', query.sortBy);
      if (query.sortDir) params.set('sortDir', query.sortDir);
    }
    const qs = params.toString() ? `?${params.toString()}` : '';
    return await api.get<{ data: Candidate[]; total: number; page: number; pageSize: number }>(
      `/api/candidates${qs}`
    );
  },

  getById: async (id: string) => {
    return await api.get<{ data: Candidate }>(`/api/candidates/${id}`);
  },

  create: async (formData: FormData) => {
    return await api.post<{ data: Candidate }>('/api/candidates', formData);
  },

  update: async (id: string, data: Partial<Candidate> | FormData | Record<string, any>) => {
    return await api.patch<{ data: Candidate }>(`/api/candidates/${id}`, data);
  },

  /** HR / admin only. */
  remove: async (id: string) => {
    return await api.delete<{ data: { id: string; name: string } }>(`/api/candidates/${id}`);
  },

  addRound: async (
    id: string,
    round: {
      roundNumber?: number;
      roundName?: string;
      interviewDate: string;
      interviewedBy: string;
      notes?: string;
      status?: string;
    }
  ) => {
    return await api.post<{ data: Candidate }>(`/api/candidates/${id}/rounds`, round);
  },

  updateRound: async (
    id: string,
    roundId: string,
    round: {
      roundNumber?: number;
      roundName?: string;
      interviewDate?: string;
      interviewedBy?: string;
      notes?: string;
      status?: string;
    }
  ) => {
    return await api.patch<{ data: Candidate }>(`/api/candidates/${id}/rounds/${roundId}`, round);
  },

  deleteRound: async (id: string, roundId: string) => {
    return await api.delete<{ data: Candidate }>(`/api/candidates/${id}/rounds/${roundId}`);
  },
};
