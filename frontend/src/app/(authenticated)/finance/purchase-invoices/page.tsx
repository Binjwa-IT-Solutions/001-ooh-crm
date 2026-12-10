'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { RequireAuth } from '@/shared/auth/require-auth';

export default function PurchaseInvoicesRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/finance/invoices?tab=purchase_invoices');
  }, [router]);

  return (
    <RequireAuth permission="finance.view_payments">
      <div className="p-8 text-center text-xs text-slate-500">
        Loading Purchase Invoices...
      </div>
    </RequireAuth>
  );
}
