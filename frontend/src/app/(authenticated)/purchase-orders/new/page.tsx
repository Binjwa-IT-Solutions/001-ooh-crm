import { redirect } from 'next/navigation';

export default function NewPurchaseOrderPage() {
  // POs are created from Finance → Invoices.
  redirect('/finance/invoices?tab=purchase_orders&action=create-po');
}

