import { redirect } from 'next/navigation';

/** Sidebar "Payments" opens its first sub-page. */
export default function PaymentsPage() {
  redirect('/finance/payments-in');
}
