import { api } from '../../shared/api/client';

export const FINANCE_ATR_CATEGORIES = ['Daily update', 'Additional task', 'Other work'] as const;
export type FinanceAtrCategory = (typeof FINANCE_ATR_CATEGORIES)[number];

export const ACTIVITY_KINDS = [
  { key: 'salesInvoices', label: 'Sales invoices' },
  { key: 'proformaInvoices', label: 'Proforma invoices' },
  { key: 'purchaseInvoices', label: 'Purchase invoices (PI)' },
  { key: 'purchaseOrders', label: 'Purchase orders (PO)' },
  { key: 'paymentsReceived', label: 'Payments received' },
  { key: 'paymentsSent', label: 'Payments sent' },
  { key: 'expenses', label: 'Expenses' },
] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number]['key'];

/** Count and paise. */
export type ActivityCounts = Record<ActivityKind, { count: number; amount: number }>;

export interface FinanceAtrEntry {
  id: string;
  date: string;
  category: FinanceAtrCategory;
  title: string;
  details: string;
  createdAt: string;
}

/** One bill / payment / expense behind a count. */
export interface ActivityItem {
  kind: ActivityKind;
  /** The invoice / PO / PI itself (not set for payments and expenses). */
  docId: string;
  /** Bills a payment paid. */
  bills: { id: string; number: string }[];
  ref: string;
  party: string;
  note: string;
  amount: number;
  at: string;
}

/** One person's work on one day. */
export interface FinanceAtrDay {
  date: string;
  userId: string;
  userName: string;
  activity: ActivityCounts;
  items: ActivityItem[];
  entries: FinanceAtrEntry[];
}

export interface FinanceAtrResponse {
  range: { from: string; to: string };
  days: FinanceAtrDay[];
  totals: { activity: ActivityCounts; entries: number; daysWorked: number };
}

export interface FinanceAtrInput {
  date: string;
  category: FinanceAtrCategory;
  title: string;
  details?: string;
}

export const financeAtrApi = {
  list: (q: { from?: string; to?: string; userId?: string } = {}) => {
    const p = new URLSearchParams();
    if (q.from) p.set('from', q.from);
    if (q.to) p.set('to', q.to);
    if (q.userId) p.set('userId', q.userId);
    const qs = p.toString();
    return api.get<FinanceAtrResponse>(`/api/finance-atr${qs ? `?${qs}` : ''}`);
  },
  people: () => api.get<{ people: { id: string; name: string }[] }>('/api/finance-atr/people'),
  create: (data: FinanceAtrInput) => api.post<{ message: string; entry: FinanceAtrEntry }>('/api/finance-atr', data),
  update: (id: string, data: Partial<FinanceAtrInput>) =>
    api.patch<{ message: string; entry: FinanceAtrEntry }>(`/api/finance-atr/${id}`, data),
  remove: (id: string) => api.delete<{ success: boolean }>(`/api/finance-atr/${id}`),
};
