import { api } from '../../shared/api/client';

export const HR_ATR_CATEGORIES = ['Daily update', 'Additional task', 'Other work'] as const;
export type HrAtrCategory = (typeof HR_ATR_CATEGORIES)[number];

export interface HrAtrEntry {
  id: string;
  date: string;
  category: HrAtrCategory;
  title: string;
  details: string;
  callsMade: number;
  createdAt: string;
}

export interface HrAtrInterview {
  candidateId: string;
  candidateName: string;
  position: string;
  round: string;
  status: string;
  at: string;
}

/** One person's work on one day. */
export interface HrAtrDay {
  date: string;
  userId: string;
  userName: string;
  callsMade: number;
  interviewsConducted: number;
  interviews: HrAtrInterview[];
  entries: HrAtrEntry[];
}

export interface HrAtrResponse {
  range: { from: string; to: string };
  days: HrAtrDay[];
  totals: { callsMade: number; interviewsConducted: number; entries: number; daysWorked: number };
}

export interface HrAtrInput {
  date: string;
  category: HrAtrCategory;
  title: string;
  details?: string;
  callsMade?: number;
}

export const hrAtrApi = {
  list: (q: { from?: string; to?: string; userId?: string } = {}) => {
    const p = new URLSearchParams();
    if (q.from) p.set('from', q.from);
    if (q.to) p.set('to', q.to);
    if (q.userId) p.set('userId', q.userId);
    const qs = p.toString();
    return api.get<HrAtrResponse>(`/api/hr-atr${qs ? `?${qs}` : ''}`);
  },
  people: () => api.get<{ people: { id: string; name: string }[] }>('/api/hr-atr/people'),
  create: (data: HrAtrInput) => api.post<{ message: string; entry: HrAtrEntry }>('/api/hr-atr', data),
  update: (id: string, data: Partial<HrAtrInput>) => api.patch<{ message: string; entry: HrAtrEntry }>(`/api/hr-atr/${id}`, data),
  remove: (id: string) => api.delete<{ success: boolean }>(`/api/hr-atr/${id}`),
};
