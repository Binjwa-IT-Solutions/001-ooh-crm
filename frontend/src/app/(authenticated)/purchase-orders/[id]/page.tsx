import { redirect } from "next/navigation";

/** Old detail URL: open the order on the single-PO view. */
export default async function PurchaseOrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/purchase-orders?id=${encodeURIComponent(id)}&step=3`);
}
