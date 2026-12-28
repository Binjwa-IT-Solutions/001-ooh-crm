'use client';

import { useState, useEffect, useCallback, useMemo, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { RequireAuth } from '@/shared/auth/require-auth';
import { downloadXlsx } from '@/shared/xlsx';
import {
  FileText,
  Plus,
  Search,
  Filter,
  Download,
  Eye,
  Edit,
  Trash2,
  CheckCircle,
  Clock,
  AlertCircle,
  TrendingUp,
  DollarSign,
  Copy,
  History,
  ChevronDown,
  ArrowRight,
  Sparkles,
  Building2,
  CreditCard,
  ExternalLink,
  X,
} from 'lucide-react';
import { invoicesApi } from '@/modules/finance/api';
import type { Invoice, InvoiceEditLog } from '@/modules/finance/types';
import { formatCurrency, formatDate, formatPaiseAmount } from '@/modules/finance/utils/formatters';
import { InvoiceEditHistoryModal } from '@/modules/finance/components/InvoiceEditHistoryModal';
import { useInvoiceAccess } from '@/modules/finance/invoice-access';
import QuotationForm from '@/modules/quotations/components/QuotationForm';
import PurchaseOrderForm from '@/modules/purchase-orders/components/PurchaseOrderForm';
import { quotationsApi } from '@/modules/quotations/api';
import {
  convertToPurchaseInvoice,
  createPurchaseOrder,
  deletePurchaseOrder,
  duplicatePurchaseOrder,
  getPurchaseOrders,
  issuePurchaseOrder,
  updatePurchaseOrder,
} from '@/modules/purchase-orders/api';
import { getVendorName, getCampaignName } from '@/modules/purchase-orders/format';
import {
  isPurchaseInvoice,
  purchaseDocNumber,
  type PurchaseOrder,
  type PurchaseOrderFormData,
} from '@/modules/purchase-orders/types';
import type { Quotation } from '@/modules/quotations/types';

type InvoiceTab = 'sales' | 'proforma' | 'quotations' | 'purchase_orders' | 'purchase_invoices';

function InvoicesManagementContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // RBAC: the Operations team views this page; the Ops Manager may also create Proforma
  // Invoices and Purchase Orders. Sales / Purchase Invoices and conversions are Finance's.
  const access = useInvoiceAccess();
  const {
    canManageSales,
    canCreateProforma,
    canCreateQuotation,
    canManagePO,
    canManagePI,
    canSeeQuotations,
  } = access;

  /** What the user may create, in menu order. */
  const creationOptions = [
    canManageSales && 'sales',
    canCreateProforma && 'proforma',
    canSeeQuotations && canCreateQuotation && 'quotation',
    canManagePO && 'purchase_order',
    canManagePI && 'purchase_invoice',
  ].filter(Boolean) as Array<'sales' | 'proforma' | 'quotation' | 'purchase_order' | 'purchase_invoice'>;
  const hasAnyCreationPermission = creationOptions.length > 0;

  const tabParam = searchParams.get('tab');
  const initialTab: InvoiceTab =
    tabParam === 'proforma'
      ? 'proforma'
      : tabParam === 'quotations' && canSeeQuotations
      ? 'quotations'
      : tabParam === 'purchase_orders' || tabParam === 'purchase-orders'
      ? 'purchase_orders'
      : tabParam === 'purchase_invoices' || tabParam === 'purchase-invoices'
      ? 'purchase_invoices'
      : 'sales';

  const [activeTab, setActiveTab] = useState<InvoiceTab>(initialTab);

  // Invoices data state
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [totalStats, setTotalStats] = useState({
    totalAmount: 0,
    totalReceived: 0,
    totalBalance: 0,
    total: 0,
  });
  const [loading, setLoading] = useState(true);

  // Quotations data state (fetched from existing Quotations module)
  const [quotations, setQuotations] = useState<Quotation[]>([]);
  const [loadingQuotations, setLoadingQuotations] = useState(false);
  const [editingQuote, setEditingQuote] = useState<Quotation | null>(null);

  // Purchase Orders data state (fetched from existing Operations/Purchase Orders module)
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [loadingPO, setLoadingPO] = useState(false);
  const [editingPO, setEditingPO] = useState<PurchaseOrder | null>(null);

  // Tab badge counters
  const [salesCount, setSalesCount] = useState(0);
  const [proformaCount, setProformaCount] = useState(0);
  const [quotationsCount, setQuotationsCount] = useState(0);
  const [poCount, setPoCount] = useState(0);
  const [piCount, setPiCount] = useState(0);

  // Filter & Pagination state
  // ?search= (e.g. from Exceptions → overdue invoice) pre-fills the search box.
  const [search, setSearch] = useState(() => searchParams.get('search') || '');
  const [statusFilter, setStatusFilter] = useState(() => searchParams.get('status') || 'all');
  const [exporting, setExporting] = useState(false);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  // Dropdown create menu state
  const [createDropdownOpen, setCreateDropdownOpen] = useState(false);

  // Reused Creation Form State
  const [activeCreationForm, setActiveCreationForm] = useState<
    'quotation' | 'purchase_order' | 'purchase_invoice' | null
  >(null);
  const [savingPO, setSavingPO] = useState(false);
  const [creationNotification, setCreationNotification] = useState<{
    type: 'quotation' | 'purchase_order';
    title: string;
    message: string;
    viewHref: string;
    docNumber?: string;
  } | null>(null);

  // History modal state
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [historyItems, setHistoryItems] = useState<InvoiceEditLog[]>([]);
  const [historyInvoiceNum, setHistoryInvoiceNum] = useState('');

  // Sync URL action parameter (e.g. ?action=create-quotation or ?action=create-po)
  useEffect(() => {
    const action = searchParams.get('action');
    if (action === 'create-quotation' && canCreateQuotation) {
      router.replace('/finance/invoices/new?type=quotation');
    } else if (action === 'create-po' && canManagePO) {
      setEditingPO(null);
      setActiveCreationForm('purchase_order');
    } else if (action === 'create-pi' && canManagePI) {
      setEditingPO(null);
      setActiveCreationForm('purchase_invoice');
    }
  }, [searchParams, router, canCreateQuotation, canManagePO, canManagePI]);

  // Initial tab badge counts loader
  useEffect(() => {
    invoicesApi
      .getInvoices({ type: 'sales_invoice', pageSize: 1 })
      .then((res) => setSalesCount(res.total || 0))
      .catch(() => {});

    invoicesApi
      .getInvoices({ type: 'proforma', pageSize: 1 })
      .then((res) => setProformaCount(res.total || 0))
      .catch(() => {});

    if (canSeeQuotations) {
      quotationsApi
        .list({ limit: 1 })
        .then((res) => setQuotationsCount(res.meta?.total || (res.quotations ? res.quotations.length : 0)))
        .catch(() => {});
    }

    getPurchaseOrders()
      .then((res) => {
        const list = res.data || [];
        const pis = list.filter((po) => isPurchaseInvoice(po)).length;
        setPiCount(pis);
        setPoCount(list.length - pis);
      })
      .catch(() => {});
  }, []);

  const handleCloseCreationForm = () => {
    setActiveCreationForm(null);
    setEditingQuote(null);
    setEditingPO(null);
    const params = new URLSearchParams(searchParams.toString());
    if (params.has('action')) {
      params.delete('action');
      const queryStr = params.toString() ? `?${params.toString()}` : '';
      router.replace(`/finance/invoices${queryStr}`);
    }
  };

  const handleQuotationSuccess = (savedQuote: Quotation) => {
    handleCloseCreationForm();
    handleTabChange('quotations');
    fetchQuotations();
    setCreationNotification({
      type: 'quotation',
      title: 'Quotation Proposal Created',
      message: `Quotation proposal ${savedQuote.quoteNumber || ''} saved successfully from Invoices.`,
      viewHref: `/quotations?id=${savedQuote._id || savedQuote.id}&step=3`,
      docNumber: savedQuote.quoteNumber,
    });
  };

  const handlePOSuccess = (savedOrder?: any) => {
    const savedPI = isPurchaseInvoice(savedOrder);
    handleCloseCreationForm();
    handleTabChange(savedPI ? 'purchase_invoices' : 'purchase_orders');
    fetchPurchaseOrders();
    const poNum = (savedPI ? savedOrder?.purchaseInvoiceNumber : savedOrder?.poNumber) || '';
    const poId = savedOrder?._id || '';
    setCreationNotification({
      type: 'purchase_order',
      title: savedPI ? 'Purchase Invoice Saved' : 'Purchase Order Created',
      message: `${savedPI ? 'Purchase Invoice' : 'Purchase Order'} ${poNum} saved successfully from Invoices.`,
      viewHref: poId ? `/purchase-orders?id=${poId}&step=3` : '/purchase-orders',
      docNumber: poNum,
    });
  };

  const handlePOSubmit = async (
    data: PurchaseOrderFormData,
    issueImmediately?: boolean,
  ): Promise<PurchaseOrder | boolean | null> => {
    setSavingPO(true);
    try {
      let order: PurchaseOrder | null = null;
      if (editingPO?._id) {
        const res = await updatePurchaseOrder(editingPO._id, data);
        order = res.data;
      } else {
        const res = await createPurchaseOrder(data);
        order = res.data;
      }
      // Only a draft is issued; editing an issued document keeps its status.
      if (issueImmediately && order?._id && order.status === 'Draft') {
        try {
          const issueRes = await issuePurchaseOrder(order._id);
          if (issueRes?.data) {
            order = issueRes.data;
          }
        } catch (issueErr) {
          console.error('Failed to issue purchase order:', issueErr);
        }
      }
      return order;
    } catch (err: any) {
      console.error('Failed to save purchase order:', err);
      alert(err?.message || 'Failed to save purchase order');
      return null;
    } finally {
      setSavingPO(false);
    }
  };

  // Synchronize tab state with URL parameter
  const handleTabChange = (tab: InvoiceTab) => {
    setActiveTab(tab);
    setPage(1);
    setStatusFilter('all');
    setSearch('');
    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', tab);
    router.replace(`/finance/invoices?${params.toString()}`);
  };

  /** Excel of the invoices on screen: same tab, status filter and search, every page (not only this one). */
  const handleExport = async () => {
    setExporting(true);
    try {
      const type = activeTab === 'proforma' ? 'proforma' : 'sales_invoice';
      const rows: Invoice[] = [];
      for (let p = 1; p <= 200; p++) {
        const res = await invoicesApi.getInvoices({
          type,
          status: statusFilter,
          search: search.trim() || undefined,
          page: p,
          pageSize: 100,
        });
        rows.push(...((res.invoices || []) as Invoice[]));
        if (p >= (res.totalPages || 1)) break;
      }
      const sales = activeTab === 'sales';
      const rs = (paise: number) => (paise || 0) / 100;
      const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('en-GB') : '');
      const head = [
        '#', 'Date', 'Invoice Number', 'Party Name', 'GSTIN', 'Due Date', 'Taxable Value', 'GST', 'Total Amount',
        ...(sales ? ['Received', 'Balance'] : []), 'Status',
      ];
      const money = (v: number) => ({ v, s: 'money' as const });
      const body = rows.map((inv, i) => [
        i + 1, day(inv.invoiceDate), inv.invoiceNumber, inv.partyName, inv.gstin || '', day(inv.dueDate),
        money(rs(inv.taxableAmount)), money(rs(inv.taxAmount)), money(rs(inv.totalAmount)),
        ...(sales ? [money(rs(inv.amountReceived)), money(rs(inv.balanceAmount))] : []), inv.status,
      ]);
      const sum = (f: (i: Invoice) => number) => ({ v: rs(rows.reduce((t, i) => t + (f(i) || 0), 0)), s: 'moneyBold' as const });
      const total = [
        { v: 'Total', s: 'bold' as const }, '', '', '', '', '', sum((i) => i.taxableAmount), sum((i) => i.taxAmount), sum((i) => i.totalAmount),
        ...(sales ? [sum((i) => i.amountReceived), sum((i) => i.balanceAmount)] : []), '',
      ];
      const filters = [
        statusFilter !== 'all' ? `Status: ${statusFilter === 'outstanding' ? 'Outstanding Balance' : statusFilter}` : null,
        search.trim() ? `Search: ${search.trim()}` : null,
      ].filter(Boolean);
      // The file name says which filter it holds, so exports can be told apart.
      const slug = (t: string) => t.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
      const nameParts = [
        sales ? 'sales_invoices' : 'proforma_invoices',
        statusFilter !== 'all' ? slug(statusFilter === 'outstanding' ? 'outstanding-balance' : statusFilter) : 'all',
        search.trim() ? `search-${slug(search)}` : '',
        new Date().toISOString().slice(0, 10),
      ].filter(Boolean);
      downloadXlsx(nameParts.join('_'), [
        {
          name: sales ? 'Sales Invoices' : 'Proforma Invoices',
          widths: [5, 12, 18, 34, 18, 12, 15, 13, 15, ...(sales ? [15, 15] : []), 14],
          rows: [
            [{ v: sales ? 'Sales Invoices' : 'Proforma Invoices', s: 'title' }],
            [{ v: `${rows.length} invoices${filters.length ? ` · ${filters.join(' · ')}` : ' · all'}`, s: 'muted' }],
            head.map((h) => ({ v: h, s: 'header' as const })),
            ...body,
            total,
          ],
        },
      ]);
    } catch (err) {
      alert(err instanceof Error ? `Could not export: ${err.message}` : 'Could not export the invoices.');
    } finally {
      setExporting(false);
    }
  };

  const fetchInvoices = useCallback(async () => {
    setLoading(true);
    try {
      const type = activeTab === 'proforma' ? 'proforma' : 'sales_invoice';
      const res = await invoicesApi.getInvoices({
        type,
        status: statusFilter,
        search: search.trim() || undefined,
        page,
        pageSize: 20,
      });

      setInvoices(res.invoices || []);
      setTotalStats({
        totalAmount: res.totalAmount || 0,
        totalReceived: res.totalReceived || 0,
        totalBalance: res.totalBalance || 0,
        // The cards and the tab badge don't move with the status filter.
        total: res.cardCount ?? res.total ?? 0,
      });
      setTotalPages(res.totalPages || 1);

      if (activeTab === 'sales') {
        setSalesCount(res.typeTotal ?? res.total ?? 0);
      } else if (activeTab === 'proforma') {
        setProformaCount(res.typeTotal ?? res.total ?? 0);
      }
    } catch (err) {
      console.error('Failed to load invoices:', err);
    } finally {
      setLoading(false);
    }
  }, [activeTab, statusFilter, search, page]);

  const fetchQuotations = useCallback(async () => {
    setLoadingQuotations(true);
    try {
      const res = await quotationsApi.list({ limit: 200 });
      const list = res.quotations || [];
      setQuotations(list);
      setQuotationsCount(res.meta?.total || list.length);
    } catch (err) {
      console.error('Failed to load quotations:', err);
    } finally {
      setLoadingQuotations(false);
    }
  }, []);

  const fetchPurchaseOrders = useCallback(async () => {
    setLoadingPO(true);
    try {
      const res = await getPurchaseOrders();
      const list = res.data || [];
      setPurchaseOrders(list);
      const pis = list.filter((po) => isPurchaseInvoice(po)).length;
      setPiCount(pis);
      setPoCount(list.length - pis);
    } catch (err) {
      console.error('Failed to load purchase orders:', err);
    } finally {
      setLoadingPO(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'sales' || activeTab === 'proforma') {
      fetchInvoices();
    } else if (activeTab === 'quotations') {
      fetchQuotations();
    } else if (activeTab === 'purchase_orders' || activeTab === 'purchase_invoices') {
      fetchPurchaseOrders();
    }
  }, [activeTab, fetchInvoices, fetchQuotations, fetchPurchaseOrders]);

  // Quotations Filter & Pagination
  const filteredQuotations = useMemo(() => {
    const term = search.trim().toLowerCase();
    return quotations.filter((q) => {
      const clientName = (
        q.clientName ||
        (typeof q.leadId === 'object' ? q.leadId?.companyName : '') ||
        ''
      ).toLowerCase();
      const contactPerson = (
        q.clientContactPerson ||
        (typeof q.leadId === 'object' ? q.leadId?.contactPerson : '') ||
        ''
      ).toLowerCase();
      const quoteNo = (q.quoteNumber || '').toLowerCase();
      const city = (q.clientCity || '').toLowerCase();

      const matchSearch =
        !term ||
        quoteNo.includes(term) ||
        clientName.includes(term) ||
        contactPerson.includes(term) ||
        city.includes(term);

      if (!matchSearch) return false;
      if (statusFilter !== 'all' && q.status !== statusFilter) return false;
      return true;
    });
  }, [quotations, search, statusFilter]);

  const totalQuotationPages = Math.max(1, Math.ceil(filteredQuotations.length / 20));
  const paginatedQuotations = useMemo(() => {
    const startIndex = (page - 1) * 20;
    return filteredQuotations.slice(startIndex, startIndex + 20);
  }, [filteredQuotations, page]);

  const quotationMetrics = useMemo(() => {
    const totalCount = quotations.length;
    const totalPipeline = quotations.reduce(
      (sum, q) => sum + (q.total || q.subtotal || 0) / 100,
      0,
    );
    const acceptedQuotes = quotations.filter((q) => q.status === 'Accepted');
    const totalAccepted = acceptedQuotes.reduce(
      (sum, q) => sum + (q.total || q.subtotal || 0) / 100,
      0,
    );
    const pendingQuotes = quotations.filter((q) => q.status === 'Sent');
    const totalPending = pendingQuotes.reduce(
      (sum, q) => sum + (q.total || q.subtotal || 0) / 100,
      0,
    );
    const winRate =
      totalCount > 0 ? Math.round((acceptedQuotes.length / totalCount) * 100) : 0;

    return {
      totalCount,
      totalPipeline,
      totalAccepted,
      acceptedCount: acceptedQuotes.length,
      totalPending,
      pendingCount: pendingQuotes.length,
      winRate,
    };
  }, [quotations]);

  // Purchase Orders / Purchase Invoices: one list, split by documentType
  // (a PO converted to a Purchase Invoice leaves the PO tab, like Proforma → Sales Invoice).
  const isPITab = activeTab === 'purchase_invoices';
  const purchaseList = useMemo(
    () => purchaseOrders.filter((po) => isPurchaseInvoice(po) === isPITab),
    [purchaseOrders, isPITab],
  );

  const filteredPOs = useMemo(() => {
    const term = search.trim().toLowerCase();
    return purchaseList.filter((po) => {
      const poNum = `${po.poNumber || ''} ${po.purchaseInvoiceNumber || ''} ${po.vendorInvoiceNumber || ''}`.toLowerCase();
      const vendorName = getVendorName(po.vendorId, po.vendorName).toLowerCase();
      const campaignName = getCampaignName(po.campaignId, po.campaignName).toLowerCase();
      const city = (po.city || '').toLowerCase();

      const matchSearch =
        !term ||
        poNum.includes(term) ||
        vendorName.includes(term) ||
        campaignName.includes(term) ||
        city.includes(term);

      if (!matchSearch) return false;
      if (statusFilter !== 'all' && po.status !== statusFilter) return false;
      return true;
    });
  }, [purchaseList, search, statusFilter]);

  const totalPOPages = Math.max(1, Math.ceil(filteredPOs.length / 20));
  const paginatedPOs = useMemo(() => {
    const startIndex = (page - 1) * 20;
    return filteredPOs.slice(startIndex, startIndex + 20);
  }, [filteredPOs, page]);

  const poMetrics = useMemo(() => {
    const totalCount = purchaseList.length;
    const totalSpend = purchaseList.reduce(
      (sum, po) => sum + (po.totalAmount || po.negotiatedRate || 0),
      0,
    );
    const totalPaid = purchaseList.reduce(
      (sum, po) => sum + (po.paidAmount || 0),
      0,
    );
    const totalBalance = Math.max(0, totalSpend - totalPaid);
    const activeCount = purchaseList.filter(
      (po) => po.status === 'Issued' || po.status === 'Accepted',
    ).length;
    const settlementRate =
      totalSpend > 0 ? Math.round((totalPaid / totalSpend) * 100) : 0;

    return {
      totalCount,
      totalSpend,
      totalPaid,
      totalBalance,
      activeCount,
      settlementRate,
    };
  }, [purchaseList]);

  /** 1-click, like Convert to Tax Invoice on a proforma: today's date, no vendor bill no. */
  const handleConvertToPurchaseInvoice = async (po: PurchaseOrder) => {
    if (
      !confirm(
        `Convert ${po.poNumber} to a Purchase Invoice? It moves to Purchase Invoices with its payments. This can't be undone.`,
      )
    ) {
      return;
    }
    try {
      const res = await convertToPurchaseInvoice(po._id);
      handleTabChange('purchase_invoices');
      await fetchPurchaseOrders();
      setCreationNotification({
        type: 'purchase_order',
        title: 'Converted to Purchase Invoice',
        message: `${po.poNumber} is now Purchase Invoice ${res.data?.purchaseInvoiceNumber || ''}.`,
        viewHref: `/purchase-orders?id=${po._id}&step=3`,
        docNumber: res.data?.purchaseInvoiceNumber,
      });
    } catch (err: any) {
      alert(err?.message || 'Failed to convert purchase order');
    }
  };

  const handleDuplicate = async (id: string) => {
    try {
      await invoicesApi.duplicateInvoice(id);
      fetchInvoices();
    } catch (err) {
      console.error('Failed to duplicate invoice:', err);
    }
  };

  const handleConvertToSalesInvoice = async (id: string) => {
    try {
      const res = await invoicesApi.convertToSalesInvoice(id);
      if (res.invoice?.id) {
        handleTabChange('sales');
        fetchInvoices();
      }
    } catch (err: any) {
      console.error('Failed to convert proforma:', err);
      alert(err?.message || 'Failed to convert proforma invoice');
    }
  };

  const handleDelete = async (id: string, invoiceNumber: string) => {
    if (confirm(`Are you sure you want to soft-delete invoice ${invoiceNumber}?`)) {
      try {
        await invoicesApi.deleteInvoice(id);
        fetchInvoices();
      } catch (err: any) {
        alert(err?.message || 'Failed to delete invoice');
      }
    }
  };

  const handleDeletePurchaseOrder = async (po: PurchaseOrder) => {
    const label = isPurchaseInvoice(po) ? 'Purchase Invoice' : 'Purchase Order';
    const num = purchaseDocNumber(po);
    if (!confirm(`Are you sure you want to delete ${label} ${num}?`)) return;
    try {
      await deletePurchaseOrder(po._id);
      await fetchPurchaseOrders();
    } catch (err) {
      alert((err instanceof Error && err.message) || `Failed to delete ${label.toLowerCase()}`);
    }
  };

  const handleDuplicatePurchaseOrder = async (po: PurchaseOrder) => {
    const label = isPurchaseInvoice(po) ? 'Purchase Invoice' : 'Purchase Order';
    try {
      const res = await duplicatePurchaseOrder(po._id);
      await fetchPurchaseOrders();
      const copy = res.data;
      setCreationNotification({
        type: 'purchase_order',
        title: `${label} duplicated`,
        message: `${purchaseDocNumber(po)} was copied to a new draft ${copy ? purchaseDocNumber(copy) : ''}.`,
        viewHref: copy?._id ? `/purchase-orders?id=${copy._id}&step=3` : '/purchase-orders',
        docNumber: copy ? purchaseDocNumber(copy) : undefined,
      });
    } catch (err) {
      alert((err instanceof Error && err.message) || `Failed to duplicate ${label.toLowerCase()}`);
    }
  };

  /** Audit trail for a PO / Purchase Invoice. Records made before the trail existed get their key dates. */
  const openPurchaseHistory = (po: PurchaseOrder) => {
    const fromTrail: InvoiceEditLog[] = (po.editHistory ?? []).map((h) => ({
      modifiedBy: h.modifiedBy || h.modifiedByName ? { id: h.modifiedBy ?? '', name: h.modifiedByName || 'Unknown user' } : null,
      modifiedAt: h.modifiedAt,
      changesSummary: h.changesSummary,
      note: h.note,
    }));
    const legacy: (InvoiceEditLog | null)[] = [
      po.createdAt ? { modifiedBy: null, modifiedAt: po.createdAt, changesSummary: 'Created' } : null,
      po.issuedAt ? { modifiedBy: null, modifiedAt: po.issuedAt, changesSummary: 'Issued' } : null,
      po.convertedAt
        ? { modifiedBy: null, modifiedAt: po.convertedAt, changesSummary: `Converted to Purchase Invoice ${po.purchaseInvoiceNumber ?? ''}` }
        : null,
    ];
    const items = fromTrail.length > 0 ? fromTrail : legacy.filter((x): x is InvoiceEditLog => x !== null);
    setHistoryInvoiceNum(purchaseDocNumber(po));
    // Newest first, like the invoice trail.
    setHistoryItems([...items].reverse());
    setHistoryModalOpen(true);
  };

  const openHistory = (invoice: Invoice) => {
    setHistoryInvoiceNum(invoice.invoiceNumber);
    setHistoryItems(invoice.editHistory || []);
    setHistoryModalOpen(true);
  };

  const handleDownloadQuotationPdf = async (quote: Quotation) => {
    const qId = quote._id || quote.id;
    try {
      const res = await quotationsApi.getPdfUrl(qId);
      if (res?.pdfUrl) {
        window.open(res.pdfUrl, '_blank');
      } else {
        router.push(`/quotations?id=${qId}&step=4`);
      }
    } catch {
      router.push(`/quotations?id=${qId}&step=4`);
    }
  };

  // Render active creation form if triggered
  if (activeCreationForm === 'quotation') {
    return (
      <div className="space-y-6 max-w-7xl mx-auto pb-16">
        <QuotationForm
          initialQuote={editingQuote}
          onBack={handleCloseCreationForm}
          onSuccess={handleQuotationSuccess}
        />
      </div>
    );
  }

  if (activeCreationForm === 'purchase_order' || activeCreationForm === 'purchase_invoice') {
    const formIsPI = editingPO ? isPurchaseInvoice(editingPO) : activeCreationForm === 'purchase_invoice';
    return (
      <div className="space-y-6 max-w-7xl mx-auto pb-16">
        <PurchaseOrderForm
          order={editingPO}
          kind={formIsPI ? 'purchase_invoice' : 'purchase_order'}
          saving={savingPO}
          onBack={handleCloseCreationForm}
          onClose={handleCloseCreationForm}
          onSubmit={handlePOSubmit}
          onSuccess={handlePOSuccess}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-16">
      {/* Creation Success Banner */}
      {creationNotification && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-semibold text-emerald-800 flex items-center justify-between shadow-2xs">
          <div className="flex items-center gap-2">
            <CheckCircle className="h-4 w-4 text-emerald-600 flex-shrink-0" />
            <span>{creationNotification.message}</span>
            {creationNotification.viewHref && (
              <Link
                href={creationNotification.viewHref}
                className="ml-2 underline font-bold text-emerald-900 hover:text-emerald-700 inline-flex items-center gap-1"
              >
                View Document <ArrowRight className="h-3 w-3" />
              </Link>
            )}
          </div>
          <button
            type="button"
            onClick={() => setCreationNotification(null)}
            className="text-emerald-700 hover:text-emerald-900 text-xs font-bold"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Header with Title and Create Action */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Invoices</h1>
          <p className="text-xs text-slate-500 mt-1">
            Unified billing management for Tax Invoices, Proforma Invoices, Quotations, Purchase Orders and Purchase Invoices with live tracking.
          </p>
        </div>

        <div className="flex items-center gap-2">
        {/* Excel export of what the filters show (Sales / Proforma tabs) */}
        {(activeTab === 'sales' || activeTab === 'proforma') && (
          <button
            type="button"
            onClick={handleExport}
            disabled={exporting}
            title="Download the filtered invoices as an Excel file"
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
          >
            <Download className="h-4 w-4 text-emerald-600" />
            {exporting ? 'Exporting…' : 'Export Excel'}
          </button>
        )}

        {/* Create Document Split/Dropdown Button */}
        {hasAnyCreationPermission && (() => {
          // The main button creates the active tab's document when the user may; the
          // arrow lists everything they may create.
          const tabOption =
            activeTab === 'sales' ? 'sales'
            : activeTab === 'proforma' ? 'proforma'
            : activeTab === 'quotations' ? 'quotation'
            : activeTab === 'purchase_orders' ? 'purchase_order'
            : 'purchase_invoice';
          const primary = creationOptions.includes(tabOption) ? tabOption : creationOptions[0];
          const meta: Record<typeof primary, { label: string; hint: string; icon: React.ReactNode }> = {
            sales: { label: 'Create Sales Invoice', hint: 'Tax Invoice for client billing & GST', icon: <FileText className="h-4 w-4 text-[#6E1D1D] flex-shrink-0" /> },
            proforma: { label: 'Create Proforma Invoice', hint: 'Estimate / Quote for approval', icon: <FileText className="h-4 w-4 text-slate-500 flex-shrink-0" /> },
            quotation: { label: 'Create Quotation', hint: 'Quote for the client, same screen as Proforma', icon: <Sparkles className="h-4 w-4 text-amber-600 flex-shrink-0" /> },
            purchase_order: { label: 'Create Purchase Order', hint: 'Procurement order for vendors', icon: <Building2 className="h-4 w-4 text-rose-700 flex-shrink-0" /> },
            purchase_invoice: { label: 'Create Purchase Invoice', hint: "Vendor's bill, without a PO first", icon: <FileText className="h-4 w-4 text-rose-700 flex-shrink-0" /> },
          };
          const startCreate = (option: typeof primary) => {
            setCreateDropdownOpen(false);
            if (option === 'sales') router.push('/finance/invoices/new');
            else if (option === 'proforma') router.push('/finance/invoices/new?type=proforma');
            else if (option === 'quotation') router.push('/finance/invoices/new?type=quotation');
            else {
              setEditingPO(null);
              setActiveCreationForm(option);
            }
          };
          const single = creationOptions.length === 1;
          return (
            <div className="relative">
              <div className="inline-flex rounded-lg shadow-sm">
                <button
                  type="button"
                  onClick={() => startCreate(primary)}
                  className={`inline-flex items-center gap-2 ${single ? 'rounded-lg' : 'rounded-l-lg'} bg-[#6E1D1D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#581717] transition-all cursor-pointer`}
                >
                  <Plus className="h-4 w-4" />
                  {meta[primary].label}
                </button>
                {!single && (
                  <button
                    type="button"
                    onClick={() => setCreateDropdownOpen((prev) => !prev)}
                    className="inline-flex items-center rounded-r-lg bg-[#581717] px-2.5 py-2 text-xs font-semibold text-white hover:bg-[#481212] transition-colors border-l border-white/20 cursor-pointer"
                    title="More creation options"
                  >
                    <ChevronDown className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {createDropdownOpen && !single && (
                <>
                  <div
                    className="fixed inset-0 z-20"
                    onClick={() => setCreateDropdownOpen(false)}
                  />
                  <div className="absolute right-0 mt-1 z-30 w-64 rounded-xl bg-white p-1.5 shadow-xl border border-slate-200 text-xs">
                    {creationOptions.map((option) => (
                      <button
                        key={option}
                        type="button"
                        onClick={() => startCreate(option)}
                        className="w-full text-left flex items-center gap-2.5 rounded-lg px-3 py-2 text-slate-700 hover:bg-[#F8E6E6] hover:text-[#6E1D1D] transition-colors cursor-pointer"
                      >
                        {meta[option].icon}
                        <div>
                          <p className="font-semibold">{meta[option].label}</p>
                          <p className="text-[10px] text-slate-500">{meta[option].hint}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          );
        })()}
        </div>
      </div>

      {/* Tabs Navigation */}
      <div className="flex border-b border-slate-200 overflow-x-auto">
        <button
          type="button"
          onClick={() => handleTabChange('sales')}
          className={`flex items-center gap-2 px-6 py-3 text-xs font-bold transition-all border-b-2 -mb-px whitespace-nowrap ${
            activeTab === 'sales'
              ? 'border-[#6E1D1D] text-[#6E1D1D] bg-[#F8E6E6]/40'
              : 'border-transparent text-slate-500 hover:text-slate-900 hover:bg-slate-50'
          }`}
        >
          <FileText className="h-4 w-4" />
          <span>Sales Invoices</span>
          {salesCount > 0 && (
            <span className="ml-1.5 rounded-full bg-[#6E1D1D] px-2 py-0.5 text-[10px] text-white">
              {salesCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('proforma')}
          className={`flex items-center gap-2 px-6 py-3 text-xs font-bold transition-all border-b-2 -mb-px whitespace-nowrap ${
            activeTab === 'proforma'
              ? 'border-[#6E1D1D] text-[#6E1D1D] bg-[#F8E6E6]/40'
              : 'border-transparent text-slate-500 hover:text-slate-900 hover:bg-slate-50'
          }`}
        >
          <FileText className="h-4 w-4" />
          <span>Proforma Invoices</span>
          {proformaCount > 0 && (
            <span className="ml-1.5 rounded-full bg-[#6E1D1D] px-2 py-0.5 text-[10px] text-white">
              {proformaCount}
            </span>
          )}
        </button>

        {canSeeQuotations && (
        <button
          type="button"
          onClick={() => handleTabChange('quotations')}
          className={`flex items-center gap-2 px-6 py-3 text-xs font-bold transition-all border-b-2 -mb-px whitespace-nowrap ${
            activeTab === 'quotations'
              ? 'border-[#6E1D1D] text-[#6E1D1D] bg-[#F8E6E6]/40'
              : 'border-transparent text-slate-500 hover:text-slate-900 hover:bg-slate-50'
          }`}
        >
          <Sparkles className="h-4 w-4" />
          <span>Quotations</span>
          {quotationsCount > 0 && (
            <span className="ml-1.5 rounded-full bg-[#6E1D1D] px-2 py-0.5 text-[10px] text-white">
              {quotationsCount}
            </span>
          )}
        </button>
        )}

        <button
          type="button"
          onClick={() => handleTabChange('purchase_orders')}
          className={`flex items-center gap-2 px-6 py-3 text-xs font-bold transition-all border-b-2 -mb-px whitespace-nowrap ${
            activeTab === 'purchase_orders'
              ? 'border-[#6E1D1D] text-[#6E1D1D] bg-[#F8E6E6]/40'
              : 'border-transparent text-slate-500 hover:text-slate-900 hover:bg-slate-50'
          }`}
        >
          <Building2 className="h-4 w-4" />
          <span>Purchase Orders</span>
          {poCount > 0 && (
            <span className="ml-1.5 rounded-full bg-[#6E1D1D] px-2 py-0.5 text-[10px] text-white">
              {poCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('purchase_invoices')}
          className={`flex items-center gap-2 px-6 py-3 text-xs font-bold transition-all border-b-2 -mb-px whitespace-nowrap ${
            activeTab === 'purchase_invoices'
              ? 'border-[#6E1D1D] text-[#6E1D1D] bg-[#F8E6E6]/40'
              : 'border-transparent text-slate-500 hover:text-slate-900 hover:bg-slate-50'
          }`}
        >
          <FileText className="h-4 w-4" />
          <span>Purchase Invoices</span>
          {piCount > 0 && (
            <span className="ml-1.5 rounded-full bg-[#6E1D1D] px-2 py-0.5 text-[10px] text-white">
              {piCount}
            </span>
          )}
        </button>
      </div>

      {/* Dynamic Summary Cards */}
      {activeTab === 'sales' ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">Total Billed</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
                <FileText className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 text-xl font-bold text-slate-900">{formatPaiseAmount(totalStats.totalAmount)}</p>
            <p className="mt-1 text-[11px] text-slate-400">across {totalStats.total} sales invoices</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">Received In</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
                <CheckCircle className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 text-xl font-bold text-emerald-600">{formatPaiseAmount(totalStats.totalReceived)}</p>
            <p className="mt-1 text-[11px] text-emerald-600 font-medium">collected & settled</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">Outstanding Balance</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
                <Clock className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 text-xl font-bold text-[#6E1D1D]">{formatPaiseAmount(totalStats.totalBalance)}</p>
            <p className="mt-1 text-[11px] text-amber-600 font-medium">pending receivable</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">Recovery Rate</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-100 text-indigo-700">
                <TrendingUp className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 text-xl font-bold text-slate-900">
              {totalStats.totalAmount > 0
                ? `${Math.round((totalStats.totalReceived / totalStats.totalAmount) * 100)}%`
                : '100%'}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">settlement ratio</p>
          </div>
        </div>
      ) : activeTab === 'proforma' ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">Total Proforma Value</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
                <FileText className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 text-xl font-bold text-slate-900">{formatPaiseAmount(totalStats.totalAmount)}</p>
            <p className="mt-1 text-[11px] text-slate-400">{totalStats.total} proforma estimates</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">Active Proposals</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-100 text-blue-700">
                <Clock className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 text-xl font-bold text-blue-600">{totalStats.total}</p>
            <p className="mt-1 text-[11px] text-slate-400">ready for conversion</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">Quick Workflow</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-purple-100 text-purple-700">
                <ArrowRight className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 text-xs text-slate-700 font-medium">1-Click Convert to Tax Invoice</p>
            <p className="mt-1 text-[11px] text-slate-400">converts proforma to live invoice</p>
          </div>
        </div>
      ) : activeTab === 'quotations' ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">Total Pipeline Value</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
                <CreditCard className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 text-xl font-bold text-slate-900">{formatCurrency(quotationMetrics.totalPipeline)}</p>
            <p className="mt-1 text-[11px] text-slate-400">across {quotationMetrics.totalCount} quotation proposals</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">Won & Accepted</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
                <CheckCircle className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 text-xl font-bold text-emerald-600">{formatCurrency(quotationMetrics.totalAccepted)}</p>
            <p className="mt-1 text-[11px] text-emerald-600 font-medium">{quotationMetrics.acceptedCount} deals won</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">Pending Decision</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
                <Clock className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 text-xl font-bold text-[#6E1D1D]">{formatCurrency(quotationMetrics.totalPending)}</p>
            <p className="mt-1 text-[11px] text-amber-600 font-medium">{quotationMetrics.pendingCount} awaiting approval</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">Win Rate</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-100 text-indigo-700">
                <TrendingUp className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 text-xl font-bold text-slate-900">{quotationMetrics.winRate}%</p>
            <p className="mt-1 text-[11px] text-slate-400">proposal conversion</p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">{isPITab ? 'Total Billed by Vendors' : 'Total Committed Spend'}</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
                <Building2 className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 text-xl font-bold text-slate-900">{formatCurrency(poMetrics.totalSpend)}</p>
            <p className="mt-1 text-[11px] text-slate-400">
              across {poMetrics.totalCount} {isPITab ? 'purchase invoices' : 'purchase orders'}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">Disbursed / Paid</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
                <CheckCircle className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 text-xl font-bold text-emerald-600">{formatCurrency(poMetrics.totalPaid)}</p>
            <p className="mt-1 text-[11px] text-emerald-600 font-medium">vendor payouts settled</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">Pending Balance</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
                <Clock className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 text-xl font-bold text-[#6E1D1D]">{formatCurrency(poMetrics.totalBalance)}</p>
            <p className="mt-1 text-[11px] text-amber-600 font-medium">pending vendor settlement</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">{isPITab ? 'Open Invoices' : 'Active Procurements'}</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-100 text-indigo-700">
                <TrendingUp className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 text-xl font-bold text-slate-900">{poMetrics.activeCount}</p>
            <p className="mt-1 text-[11px] text-slate-400">
              {isPITab ? 'not cancelled' : 'issued & accepted orders'}
            </p>
          </div>
        </div>
      )}

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-3 rounded-xl border border-slate-200 shadow-2xs">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="text"
            placeholder={
              activeTab === 'sales'
                ? 'Search by invoice #, party, or GSTIN...'
                : activeTab === 'proforma'
                ? 'Search by proforma #, party...'
                : activeTab === 'quotations'
                ? 'Search by quote #, client, contact, city...'
                : isPITab
                ? 'Search by invoice #, PO #, vendor bill #, vendor...'
                : 'Search by PO #, vendor, campaign, city...'
            }
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-lg border border-slate-200 bg-slate-50/50 py-1.5 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#6E1D1D] focus:bg-white focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 focus:border-[#6E1D1D] focus:outline-none"
          >
            <option value="all">All Statuses</option>
            {activeTab === 'sales' ? (
              <>
                <option value="outstanding">Outstanding Balance</option>
                <option value="Draft">Draft</option>
                <option value="Sent">Sent</option>
                <option value="Partially Paid">Partially Paid</option>
                <option value="Paid">Paid</option>
                <option value="Overdue">Overdue</option>
                <option value="Cancelled">Cancelled</option>
              </>
            ) : activeTab === 'proforma' ? (
              <>
                <option value="Draft">Draft</option>
                <option value="Sent">Sent</option>
                <option value="Accepted">Accepted</option>
                <option value="Rejected">Rejected</option>
                <option value="Cancelled">Cancelled</option>
              </>
            ) : activeTab === 'quotations' ? (
              <>
                <option value="Draft">Draft</option>
                <option value="Sent">Sent</option>
                <option value="Accepted">Accepted</option>
                <option value="Rejected">Rejected</option>
                <option value="Expired">Expired</option>
              </>
            ) : (
              <>
                <option value="Draft">Draft</option>
                <option value="Issued">Issued</option>
                <option value="Accepted">Accepted</option>
                <option value="Cancelled">Cancelled</option>
              </>
            )}
          </select>
        </div>
      </div>

      {/* Sales & Proforma Invoices Table */}
      {(activeTab === 'sales' || activeTab === 'proforma') && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
          {loading ? (
            <div className="py-16 text-center text-xs text-slate-500">Loading invoice ledger...</div>
          ) : invoices.length === 0 ? (
            <div className="py-16 text-center space-y-3">
              <FileText className="h-8 w-8 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-700">
                No {activeTab === 'proforma' ? 'proforma' : 'sales'} invoices found
              </p>
              <p className="text-xs text-slate-400">
                {search || statusFilter !== 'all'
                  ? 'Try adjusting your search terms or filter.'
                  : 'Create your first invoice to get started.'}
              </p>
              {(activeTab === 'proforma' ? canCreateProforma : canManageSales) && (
                <Link
                  href={activeTab === 'proforma' ? '/finance/invoices/new?type=proforma' : '/finance/invoices/new'}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#6E1D1D] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#581717]"
                >
                  <Plus className="h-4 w-4" />
                  {activeTab === 'proforma' ? 'Create Proforma Invoice' : 'Create Sales Invoice'}
                </Link>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
                    <th className="py-3 px-3 w-10 text-center">#</th>
                    <th className="py-3 px-3">Date</th>
                    <th className="py-3 px-3">Invoice Number</th>
                    <th className="py-3 px-3">Party Name</th>
                    <th className="py-3 px-3">Due Date</th>
                    <th className="py-3 px-3 text-right">Total Amount</th>
                    {activeTab === 'sales' && (
                      <>
                        <th className="py-3 px-3 text-right">Received</th>
                        <th className="py-3 px-3 text-right">Balance</th>
                      </>
                    )}
                    <th className="py-3 px-3 text-center">Status</th>
                    <th className="py-3 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {invoices.map((inv, idx) => (
                    <tr key={inv.id} className="hover:bg-slate-50/60 transition-colors">
                      <td className="py-3 px-3 text-center text-slate-400">
                        {(page - 1) * 20 + idx + 1}
                      </td>
                      <td className="py-3 px-3 text-slate-600 font-medium">
                        {formatDate(inv.invoiceDate)}
                      </td>
                      <td className="py-3 px-3">
                        <Link
                          href={`/finance/invoices/${inv.id}`}
                          className="font-bold text-[#6E1D1D] hover:underline font-mono"
                        >
                          {inv.invoiceNumber}
                        </Link>
                      </td>
                      <td className="py-3 px-3">
                        <p className="font-semibold text-slate-900">{inv.partyName}</p>
                        {inv.gstin && <p className="text-[10px] text-slate-400 font-mono">GST: {inv.gstin}</p>}
                      </td>
                      <td className="py-3 px-3 text-slate-500">{formatDate(inv.dueDate)}</td>
                      <td className="py-3 px-3 text-right font-bold text-slate-900">
                        {formatPaiseAmount(inv.totalAmount)}
                      </td>
                      {activeTab === 'sales' && (
                        <>
                          <td className="py-3 px-3 text-right font-semibold text-emerald-600">
                            {formatPaiseAmount(inv.amountReceived)}
                          </td>
                          <td className="py-3 px-3 text-right font-bold">
                            <span className={inv.balanceAmount > 0 ? 'text-[#6E1D1D]' : 'text-slate-400'}>
                              {formatPaiseAmount(inv.balanceAmount)}
                            </span>
                          </td>
                        </>
                      )}
                      <td className="py-3 px-3 text-center">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            inv.status === 'Paid'
                              ? 'bg-emerald-100 text-emerald-800'
                              : inv.status === 'Partially Paid'
                              ? 'bg-amber-100 text-amber-800'
                              : inv.status === 'Overdue'
                              ? 'bg-red-100 text-red-800'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {inv.status}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {/* View */}
                          <Link
                            href={`/finance/invoices/${inv.id}`}
                            className="p-1 text-slate-400 hover:text-slate-700 rounded hover:bg-slate-100"
                            title="View Invoice"
                          >
                            <Eye className="h-4 w-4" />
                          </Link>

                          {/* Convert to Sales Invoice (for proforma) */}
                          {activeTab === 'proforma' && access.canConvertProforma && (
                            <button
                              type="button"
                              onClick={() => handleConvertToSalesInvoice(inv.id)}
                              className="p-1 text-[#6E1D1D] hover:bg-[#F8E6E6] rounded"
                              title="Convert to Sales Tax Invoice"
                            >
                              <ArrowRight className="h-4 w-4" />
                            </button>
                          )}

                          {/* Edit */}
                          {access.canEditInvoice(activeTab === 'proforma' ? 'proforma' : 'sales_invoice') && (
                            <Link
                              href={`/finance/invoices/${inv.id}/edit`}
                              className="p-1 text-slate-400 hover:text-slate-700 rounded hover:bg-slate-100"
                              title="Edit"
                            >
                              <Edit className="h-4 w-4" />
                            </Link>
                          )}

                          {/* History */}
                          <button
                            type="button"
                            onClick={() => openHistory(inv)}
                            className="p-1 text-slate-400 hover:text-slate-700 rounded hover:bg-slate-100"
                            title="Audit Trail"
                          >
                            <History className="h-4 w-4" />
                          </button>

                          {/* Duplicate */}
                          {access.canDuplicate && (
                            <button
                              type="button"
                              onClick={() => handleDuplicate(inv.id)}
                              className="p-1 text-slate-400 hover:text-slate-700 rounded hover:bg-slate-100"
                              title="Duplicate"
                            >
                              <Copy className="h-4 w-4" />
                            </button>
                          )}

                          {/* Download PDF */}
                          <a
                            href={invoicesApi.getPdfDownloadUrl(inv.id)}
                            target="_blank"
                            rel="noreferrer"
                            className="p-1 text-slate-400 hover:text-slate-700 rounded hover:bg-slate-100"
                            title="Download PDF"
                          >
                            <Download className="h-4 w-4" />
                          </a>

                          {/* Delete */}
                          {access.canDeleteInvoice && (
                            <button
                              type="button"
                              onClick={() => handleDelete(inv.id, inv.invoiceNumber)}
                              className="p-1 text-slate-400 hover:text-red-600 rounded hover:bg-slate-100"
                              title="Delete"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination footer */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 bg-slate-50 text-xs">
              <span className="text-slate-500">
                Page {page} of {totalPages}
              </span>
              <div className="flex gap-1">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 rounded border border-slate-200 bg-white text-slate-700 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="px-2.5 py-1 rounded border border-slate-200 bg-white text-slate-700 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Quotations Table */}
      {activeTab === 'quotations' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
          {loadingQuotations ? (
            <div className="py-16 text-center text-xs text-slate-500">Loading quotation proposals...</div>
          ) : paginatedQuotations.length === 0 ? (
            <div className="py-16 text-center space-y-3">
              <Sparkles className="h-8 w-8 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-700">No quotation proposals found</p>
              <p className="text-xs text-slate-400">
                {search || statusFilter !== 'all'
                  ? 'Try adjusting your search terms or filter.'
                  : 'Create your first quotation proposal to get started.'}
              </p>
              {canCreateQuotation && (
                <button
                  type="button"
                  onClick={() => router.push('/finance/invoices/new?type=quotation')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#6E1D1D] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#581717]"
                >
                  <Plus className="h-4 w-4" />
                  Create Quotation
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
                    <th className="py-3 px-3 w-10 text-center">#</th>
                    <th className="py-3 px-3">Date</th>
                    <th className="py-3 px-3">Quote Number</th>
                    <th className="py-3 px-3">Client / Party Name</th>
                    <th className="py-3 px-3">Valid Until</th>
                    <th className="py-3 px-3 text-right">Total Amount</th>
                    <th className="py-3 px-3 text-center">Status</th>
                    <th className="py-3 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedQuotations.map((quote, idx) => {
                    const clientName =
                      quote.clientName ||
                      (typeof quote.leadId === 'object' ? quote.leadId?.companyName : '') ||
                      'Unnamed Client';
                    const contact =
                      quote.clientContactPerson ||
                      (typeof quote.leadId === 'object' ? quote.leadId?.contactPerson : '');
                    const qId = quote._id || quote.id;
                    const totalVal = (quote.total || quote.subtotal || 0) / 100;

                    return (
                      <tr key={qId || idx} className="hover:bg-slate-50/60 transition-colors">
                        <td className="py-3 px-3 text-center text-slate-400">
                          {(page - 1) * 20 + idx + 1}
                        </td>
                        <td className="py-3 px-3 text-slate-600 font-medium">
                          {formatDate(quote.createdAt)}
                        </td>
                        <td className="py-3 px-3">
                          <Link
                            href={`/quotations?id=${qId}&step=3`}
                            className="font-bold text-[#6E1D1D] hover:underline font-mono"
                          >
                            {quote.quoteNumber || 'Draft Quote'}
                          </Link>
                        </td>
                        <td className="py-3 px-3">
                          <p className="font-semibold text-slate-900">{clientName}</p>
                          {(quote.clientCity || contact) && (
                            <p className="text-[10px] text-slate-400">
                              {[contact, quote.clientCity].filter(Boolean).join(' • ')}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-3 text-slate-500">{formatDate(quote.validUntil)}</td>
                        <td className="py-3 px-3 text-right font-bold text-slate-900">
                          {formatCurrency(totalVal)}
                        </td>
                        <td className="py-3 px-3 text-center">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              quote.status === 'Accepted'
                                ? 'bg-emerald-100 text-emerald-800'
                                : quote.status === 'Sent'
                                ? 'bg-blue-100 text-blue-800'
                                : quote.status === 'Rejected'
                                ? 'bg-rose-100 text-rose-800'
                                : quote.status === 'Expired'
                                ? 'bg-slate-100 text-slate-700'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {quote.status}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right">
                          <div className="flex items-center justify-end gap-1">
                            {/* View in Sales */}
                            <Link
                              href={`/quotations?id=${qId}&step=3`}
                              className="p-1 text-slate-400 hover:text-slate-700 rounded hover:bg-slate-100"
                              title="View Quotation Details"
                            >
                              <Eye className="h-4 w-4" />
                            </Link>

                            {/* Edit */}
                            {canCreateQuotation && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingQuote(quote);
                                  setActiveCreationForm('quotation');
                                }}
                                className="p-1 text-slate-400 hover:text-slate-700 rounded hover:bg-slate-100"
                                title="Edit Quotation"
                              >
                                <Edit className="h-4 w-4" />
                              </button>
                            )}

                            {/* Download PDF */}
                            <button
                              type="button"
                              onClick={() => handleDownloadQuotationPdf(quote)}
                              className="p-1 text-slate-400 hover:text-slate-700 rounded hover:bg-slate-100"
                              title="Download Quotation PDF"
                            >
                              <Download className="h-4 w-4" />
                            </button>

                            {/* Open Proposal Center in Sales */}
                            <Link
                              href={`/quotations?id=${qId}&step=1`}
                              className="p-1 text-slate-400 hover:text-[#6E1D1D] rounded hover:bg-[#F8E6E6]"
                              title="Open in Sales Proposal Center"
                            >
                              <ExternalLink className="h-4 w-4" />
                            </Link>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Quotation Pagination */}
          {totalQuotationPages > 1 && (
            <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 bg-slate-50 text-xs">
              <span className="text-slate-500">
                Page {page} of {totalQuotationPages} ({filteredQuotations.length} total)
              </span>
              <div className="flex gap-1">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 rounded border border-slate-200 bg-white text-slate-700 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page >= totalQuotationPages}
                  onClick={() => setPage((p) => Math.min(totalQuotationPages, p + 1))}
                  className="px-2.5 py-1 rounded border border-slate-200 bg-white text-slate-700 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Purchase Orders / Purchase Invoices Table */}
      {(activeTab === 'purchase_orders' || activeTab === 'purchase_invoices') && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
          {loadingPO ? (
            <div className="py-16 text-center text-xs text-slate-500">
              {isPITab ? 'Loading purchase invoices...' : 'Loading purchase orders...'}
            </div>
          ) : paginatedPOs.length === 0 ? (
            <div className="py-16 text-center space-y-3">
              <Building2 className="h-8 w-8 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-700">
                {isPITab ? 'No purchase invoices found' : 'No purchase orders found'}
              </p>
              <p className="text-xs text-slate-400">
                {search || statusFilter !== 'all'
                  ? 'Try adjusting your search terms or filter.'
                  : isPITab
                  ? 'Create a purchase invoice, or convert an issued purchase order when the vendor bills you.'
                  : 'Create your first purchase order to get started.'}
              </p>
              {(isPITab ? canManagePI : canManagePO) && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingPO(null);
                    setActiveCreationForm(isPITab ? 'purchase_invoice' : 'purchase_order');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#6E1D1D] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#581717]"
                >
                  <Plus className="h-4 w-4" />
                  {isPITab ? 'Create Purchase Invoice' : 'Create Purchase Order'}
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
                    <th className="py-3 px-3 w-10 text-center">#</th>
                    <th className="py-3 px-3">Date</th>
                    <th className="py-3 px-3">{isPITab ? 'Invoice Number' : 'PO Number'}</th>
                    <th className="py-3 px-3">Vendor Name</th>
                    <th className="py-3 px-3">Campaign</th>
                    <th className="py-3 px-3 text-right">Total Amount</th>
                    <th className="py-3 px-3 text-right">Paid</th>
                    <th className="py-3 px-3 text-right">Balance</th>
                    <th className="py-3 px-3 text-center">Status</th>
                    <th className="py-3 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedPOs.map((po, idx) => {
                    const vendorName = getVendorName(po.vendorId, po.vendorName);
                    const campaignName = getCampaignName(po.campaignId, po.campaignName);
                    const totalAmt = po.totalAmount || po.negotiatedRate || 0;
                    const paidAmt = po.paidAmount || 0;
                    const balanceAmt = Math.max(0, totalAmt - paidAmt);
                    const poDate = isPITab
                      ? po.purchaseInvoiceDate || po.convertedAt || po.createdAt
                      : po.poDate || po.createdAt;
                    const convertible = !isPITab && (po.status === 'Issued' || po.status === 'Accepted');

                    return (
                      <tr key={po._id || idx} className="hover:bg-slate-50/60 transition-colors">
                        <td className="py-3 px-3 text-center text-slate-400">
                          {(page - 1) * 20 + idx + 1}
                        </td>
                        <td className="py-3 px-3 text-slate-600 font-medium">
                          {formatDate(poDate)}
                        </td>
                        <td className="py-3 px-3">
                          <Link
                            href={`/purchase-orders?id=${po._id}&step=3`}
                            className="font-bold text-[#6E1D1D] hover:underline font-mono"
                          >
                            {isPITab ? po.purchaseInvoiceNumber || po.poNumber : po.poNumber || 'Draft PO'}
                          </Link>
                          {isPITab && (po.convertedAt || po.vendorInvoiceNumber) && (
                            <p className="text-[10px] text-slate-400">
                              {[po.convertedAt ? `PO ${po.poNumber}` : '', po.vendorInvoiceNumber ? `Bill ${po.vendorInvoiceNumber}` : '']
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <p className="font-semibold text-slate-900">{vendorName}</p>
                          {po.city && <p className="text-[10px] text-slate-400">{po.city}</p>}
                        </td>
                        <td className="py-3 px-3">
                          <p className="text-slate-700 font-medium">{campaignName}</p>
                        </td>
                        <td className="py-3 px-3 text-right font-bold text-slate-900">
                          {formatCurrency(totalAmt)}
                        </td>
                        <td className="py-3 px-3 text-right font-semibold text-emerald-600">
                          {formatCurrency(paidAmt)}
                        </td>
                        <td className="py-3 px-3 text-right font-bold">
                          <span className={balanceAmt > 0 ? 'text-[#6E1D1D]' : 'text-slate-400'}>
                            {formatCurrency(balanceAmt)}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-center">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              po.status === 'Accepted'
                                ? 'bg-emerald-100 text-emerald-800'
                                : po.status === 'Issued'
                                ? 'bg-blue-100 text-blue-800'
                                : po.status === 'Cancelled'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {po.status}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right">
                          <div className="flex items-center justify-end gap-1">
                            {/* View in Operations */}
                            <Link
                              href={`/purchase-orders?id=${po._id}&step=3`}
                              className="p-1 text-slate-400 hover:text-slate-700 rounded hover:bg-slate-100"
                              title={isPITab ? 'View Purchase Invoice' : 'View Purchase Order Details'}
                            >
                              <Eye className="h-4 w-4" />
                            </Link>

                            {/* Convert to Purchase Invoice (for issued POs) */}
                            {access.canConvertPO && convertible && (
                              <button
                                type="button"
                                onClick={() => handleConvertToPurchaseInvoice(po)}
                                className="p-1 text-slate-400 hover:text-[#6E1D1D] rounded hover:bg-[#F8E6E6]"
                                title="Convert to Purchase Invoice"
                              >
                                <ArrowRight className="h-4 w-4" />
                              </button>
                            )}

                            {/* Edit (like Sales Invoices: also after issue — logged on the audit trail; not once cancelled) */}
                            {(isPITab ? canManagePI : canManagePO) && po.status !== 'Cancelled' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingPO(po);
                                  setActiveCreationForm(isPITab ? 'purchase_invoice' : 'purchase_order');
                                }}
                                className="p-1 text-slate-400 hover:text-slate-700 rounded hover:bg-slate-100"
                                title={isPITab ? 'Edit Purchase Invoice' : 'Edit Purchase Order'}
                              >
                                <Edit className="h-4 w-4" />
                              </button>
                            )}

                            {/* History */}
                            <button
                              type="button"
                              onClick={() => openPurchaseHistory(po)}
                              className="p-1 text-slate-400 hover:text-slate-700 rounded hover:bg-slate-100"
                              title="Audit Trail"
                            >
                              <History className="h-4 w-4" />
                            </button>

                            {/* Duplicate → new draft */}
                            {(isPITab ? canManagePI : canManagePO) && (
                              <button
                                type="button"
                                onClick={() => handleDuplicatePurchaseOrder(po)}
                                className="p-1 text-slate-400 hover:text-slate-700 rounded hover:bg-slate-100"
                                title="Duplicate"
                              >
                                <Copy className="h-4 w-4" />
                              </button>
                            )}

                            {/* Download PDF: opens the document and its save-as-PDF / print dialog */}
                            <Link
                              href={`/purchase-orders?id=${po._id}&step=4&print=1`}
                              target="_blank"
                              className="p-1 text-slate-400 hover:text-slate-700 rounded hover:bg-slate-100"
                              title="Download PDF"
                            >
                              <Download className="h-4 w-4" />
                            </Link>

                            {/* Delete (not once payments are recorded against it) */}
                            {access.canDeleteInvoice && paidAmt === 0 && (
                              <button
                                type="button"
                                onClick={() => handleDeletePurchaseOrder(po)}
                                className="p-1 text-slate-400 hover:text-red-600 rounded hover:bg-red-50"
                                title={isPITab ? 'Delete Purchase Invoice' : 'Delete Purchase Order'}
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* PO Pagination */}
          {totalPOPages > 1 && (
            <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 bg-slate-50 text-xs">
              <span className="text-slate-500">
                Page {page} of {totalPOPages} ({filteredPOs.length} total)
              </span>
              <div className="flex gap-1">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 rounded border border-slate-200 bg-white text-slate-700 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page >= totalPOPages}
                  onClick={() => setPage((p) => Math.min(totalPOPages, p + 1))}
                  className="px-2.5 py-1 rounded border border-slate-200 bg-white text-slate-700 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Edit History Modal */}
      <InvoiceEditHistoryModal
        isOpen={historyModalOpen}
        onClose={() => setHistoryModalOpen(false)}
        invoiceNumber={historyInvoiceNum}
        history={historyItems}
      />
    </div>
  );
}

export default function InvoicesPage() {
  return (
    <RequireAuth permission="finance.view_payments">
      <Suspense fallback={<div className="p-8 text-center text-xs text-slate-500">Loading invoices...</div>}>
        <InvoicesManagementContent />
      </Suspense>
    </RequireAuth>
  );
}
