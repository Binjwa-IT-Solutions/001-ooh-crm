import { useState, useEffect, useCallback } from 'react';
import { financeApi, type ProfitOverviewRange, type SalesOverview } from '../api';
import type { PaymentIn } from '../types';

export interface SalesDashboardData {
  /** Billed / received / to collect and the breakdowns, from Sales Invoices. */
  overview: SalesOverview | null;
  /** Latest client payments received (all, newest first). */
  recentPayments: PaymentIn[];
}

export function useSalesDashboard(range: ProfitOverviewRange = 'all') {
  const [data, setData] = useState<SalesDashboardData>({ overview: null, recentPayments: [] });
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [overview, paymentsRes] = await Promise.all([
        financeApi.getSalesOverview(range),
        financeApi.getPaymentsIn({ limit: 10 }),
      ]);
      setData({ overview, recentPayments: (paymentsRes.payments || []).slice(0, 10) });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load sales dashboard');
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    fetchData();
    // Auto-refresh every 15 minutes
    const interval = setInterval(fetchData, 15 * 60 * 1000);
    return () => clearInterval(interval);
  }, [fetchData]);

  return { data, loading, error, refresh: fetchData };
}
