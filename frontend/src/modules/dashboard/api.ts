import { api } from '@/shared/api/client';
import type { AdminDashboardData } from './types';
import type { HrDashboardData, MarketingDashboardData, MyDashboard, OpsDashboardData, SalesDashboardData } from './role-types';

export const dashboardApi = {
  async getOverview(): Promise<AdminDashboardData> {
    const res = await api.get<{ success: boolean; data: AdminDashboardData }>('/api/dashboard/overview');
    return res.data;
  },
  async getMine(): Promise<MyDashboard> {
    return (await api.get<{ success: boolean; data: MyDashboard }>('/api/dashboard/me')).data;
  },
  async getHr(): Promise<HrDashboardData> {
    return (await api.get<{ success: boolean; data: HrDashboardData }>('/api/dashboard/hr')).data;
  },
  async getOps(): Promise<OpsDashboardData> {
    return (await api.get<{ success: boolean; data: OpsDashboardData }>('/api/dashboard/ops')).data;
  },
  async getSales(): Promise<SalesDashboardData> {
    return (await api.get<{ success: boolean; data: SalesDashboardData }>('/api/dashboard/sales')).data;
  },
  async getMarketing(): Promise<MarketingDashboardData> {
    return (await api.get<{ success: boolean; data: MarketingDashboardData }>('/api/dashboard/marketing')).data;
  },
};
