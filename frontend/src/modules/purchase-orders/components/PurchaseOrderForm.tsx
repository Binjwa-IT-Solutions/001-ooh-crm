'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  Check,
  ChevronDown,
  Lock,
  MapPin,
  Pencil,
  Plus,
  X,
} from 'lucide-react';

import {
  isPurchaseInvoice,
  type CampaignOption,
  type PurchaseDocumentType,
  type PurchaseOrder,
  type PurchaseOrderFormData,
  type PurchaseOrderLineItem,
  type VendorOption,
} from '../types';

import { createVendorForPO, getCampaignOptionsForPO, getVendorOptionsForPO, uploadVendorDocumentsForPO } from '../api';
import { AddSiteModal, type SiteInvoiceLine, type SiteLine } from '@/modules/finance/components/AddSiteModal';
import { taxBreakdown, taxLabel, taxSplitText, type InvoiceTaxType } from '@/modules/finance/tax';
import { autoRoundOff, signedRupees } from '../totals';
import VendorForm, { type VendorFormExtras } from '@/modules/vendors/components/VendorForm';
import { toVendorPayload } from '@/modules/vendors/validation';
import type { VendorFormData } from '@/modules/vendors/types';
import { useAuth } from '@/shared/auth/auth-context';
import { loadCompanyProfile, type CompanyProfile } from '@/shared/company-profile';

interface Props {
  order: PurchaseOrder | null;
  saving: boolean;
  onBack?: () => void;
  onClose?: () => void;
  onSubmit: (
    data: PurchaseOrderFormData,
    issueImmediately?: boolean,
  ) => Promise<PurchaseOrder | boolean | null>;
  onSuccess: (savedOrder?: any) => void;
  /** What a new document is; an existing one keeps its own kind. Default purchase_order. */
  kind?: PurchaseDocumentType;
}

/** One bill row — always created / changed through the Add Item popup. Rupees. */
interface PoRow {
  name: string;
  description: string;
  hsn: string;
  /** Identical sites (the popup's Quantity). */
  quantity: number;
  /** Per unit: the popup's full price ÷ Quantity. */
  rateRupees: number;
  /** For the whole line. */
  discountRupees: number;
  taxPercent: number;
  taxType: InvoiceTaxType;
  site: SiteLine;
}

const PLACES_STORAGE_KEY = 'mo_saved_places_of_supply';

const rupees = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

const DAY_MS = 24 * 60 * 60 * 1000;
function siteDays(s: SiteLine): number | undefined {
  if (s.hasCustomDates && s.startDate && s.endDate) {
    const d = Math.ceil((new Date(s.endDate).getTime() - new Date(s.startDate).getTime()) / DAY_MS) + 1;
    if (d >= 1) return d;
  }
  const typed = Math.floor(Number(s.days));
  return typed >= 1 ? typed : undefined;
}

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Dates for a campaign created from this PO: the items' own dates when set,
 * otherwise from the PO date for the longest item duration (30 days if none).
 */
function campaignDatesFrom(rows: PoRow[], poDate: string) {
  const starts = rows.filter((r) => r.site.hasCustomDates && r.site.startDate).map((r) => r.site.startDate).sort();
  const ends = rows.filter((r) => r.site.hasCustomDates && r.site.endDate).map((r) => r.site.endDate).sort();
  const start = new Date(starts[0] || poDate || isoDay(new Date()));
  const longest = Math.max(0, ...rows.map((r) => siteDays(r.site) ?? 0)) || 30;
  let end = ends.length ? new Date(ends[ends.length - 1]) : new Date(start.getTime() + (longest - 1) * DAY_MS);
  if (end <= start) end = new Date(start.getTime() + DAY_MS);
  return { startDate: isoDay(start), endDate: isoDay(end) };
}

const rowFromSite = (s: SiteInvoiceLine): PoRow => ({
  name: s.name,
  description: s.description,
  hsn: s.hsn,
  quantity: s.quantity || 1,
  rateRupees: s.rateRupees,
  discountRupees: s.discountRupees,
  taxPercent: s.taxPercent,
  taxType: s.taxType,
  site: s.site,
});

const round2 = (n: number) => Math.round(n * 100) / 100;

/** A saved PO line back into a row. Older lines (no site card) get one built from their values. */
function rowFromSaved(li: PurchaseOrderLineItem): PoRow {
  const qty = li.qty || 1;
  const unitRate = li.rate ?? li.ratePerDay ?? (li.negotiatedRatePerDay || 0) * (li.days || 1);
  const base = round2(unitRate * qty);
  const discount = li.discount || 0;
  const taxPercent = li.tax ?? 0;
  const taxType: InvoiceTaxType = li.taxType === 'IGST' ? 'IGST' : 'GST';
  const name = li.item || li.service || li.spaceType || 'Item';
  const saved = li.site as Partial<SiteLine> | null | undefined;
  const site: SiteLine = saved?.description
    ? ({ ...saved } as SiteLine)
    : {
        description: name,
        hsn: li.hsn || '',
        sizeHeight: '',
        sizeLength: '',
        rate: base ? String(base) : '',
        days: li.days ? String(li.days) : '',
        hasCustomDates: false,
        startDate: '',
        endDate: '',
        discountPercent: base > 0 ? Math.round((discount / base) * 10000) / 100 : 0,
        taxPercent,
        taxType,
      };
  return {
    name,
    description: li.description || li.city || '',
    hsn: li.hsn || '',
    quantity: qty,
    rateRupees: unitRate,
    discountRupees: discount,
    taxPercent,
    taxType,
    site,
  };
}

const fieldCls =
  'w-full rounded-xl border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-800 outline-none transition focus:border-[#A8333B] focus:ring-2 focus:ring-[#F9DADA]';

export default function PurchaseOrderForm({ order, saving, onBack, onClose, onSubmit, onSuccess, kind }: Props) {
  const { hasPermission } = useAuth();
  // Same form for both: a Purchase Invoice is a PO-shaped bill, saved with its own MO-PI number.
  const isPI = order ? isPurchaseInvoice(order) : kind === 'purchase_invoice';
  const docLabel = isPI ? 'Purchase Invoice' : 'Purchase Order';
  const [vendorInvoiceNumber, setVendorInvoiceNumber] = useState(order?.vendorInvoiceNumber || '');
  const canAddVendor =
    hasPermission('finance.manage') || hasPermission('purchase_orders.manage') || hasPermission('vendors.manage');

  // Bill From — Company settings (admin-managed), read-only here
  const [company, setCompany] = useState<CompanyProfile | null>(null);
  const [companyLoaded, setCompanyLoaded] = useState(false);

  // Campaign: pick an existing one, or type a new one (created with the PO)
  const [campaignQuery, setCampaignQuery] = useState('');
  const [campaignId, setCampaignId] = useState('');
  const [campaignOpen, setCampaignOpen] = useState(false);
  const campaignRef = useRef<HTMLDivElement>(null);

  // Vendor
  const [vendorQuery, setVendorQuery] = useState('');
  const [vendorId, setVendorId] = useState('');
  const [vendorOpen, setVendorOpen] = useState(false);
  const vendorRef = useRef<HTMLDivElement>(null);
  const [vendorModalOpen, setVendorModalOpen] = useState(false);
  const [creatingVendor, setCreatingVendor] = useState(false);
  const [vendorNotice, setVendorNotice] = useState<string | null>(null);

  // Place of Supply: typed, with suggestions from earlier POs
  const [placeOfSupply, setPlaceOfSupply] = useState('');
  const [savedPlaces, setSavedPlaces] = useState<string[]>([]);
  const [posOpen, setPosOpen] = useState(false);
  const posRef = useRef<HTMLDivElement>(null);

  // Vendor address & GSTIN on the PO
  const [vendorAddress, setVendorAddress] = useState('');
  const [vendorGstin, setVendorGstin] = useState('');
  const [isEditingVendorAddr, setIsEditingVendorAddr] = useState(false);

  const [poDate, setPoDate] = useState(() => new Date().toISOString().split('T')[0]);

  // Items / Media Services — rows come only from the Add Item popup
  const [rows, setRows] = useState<PoRow[]>([]);
  const [siteModalMode, setSiteModalMode] = useState<'add' | 'edit' | null>(null);
  const [siteNotice, setSiteNotice] = useState<string | null>(null);
  // Round Off: automatic (to the whole rupee) unless the saved one was typed by hand.
  const [roundOffAuto, setRoundOffAuto] = useState(
    () =>
      !order ||
      Math.abs((order.roundOff || 0) - autoRoundOff((order.subtotal || 0) + (order.gstAmount || 0))) < 0.005,
  );
  const [roundOffTyped, setRoundOffTyped] = useState(() => String(order?.roundOff ?? 0));


  // Terms & Conditions
  const [showTerms, setShowTerms] = useState(true);
  const [terms, setTerms] = useState<string[]>([
    'Payment within 30 days.',
    'Installation as per agreed timeline.',
    'Any damage will be vendor responsibility.',
  ]);

  const [campaigns, setCampaigns] = useState<CampaignOption[]>([]);
  const [vendors, setVendors] = useState<VendorOption[]>([]);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [error, setError] = useState('');

  // Close dropdowns on click outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      const t = event.target as Node;
      if (campaignRef.current && !campaignRef.current.contains(t)) setCampaignOpen(false);
      if (vendorRef.current && !vendorRef.current.contains(t)) setVendorOpen(false);
      if (posRef.current && !posRef.current.contains(t)) setPosOpen(false);
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(PLACES_STORAGE_KEY);
      const parsed = stored ? JSON.parse(stored) : null;
      if (Array.isArray(parsed)) setSavedPlaces(parsed);
    } catch {
      /* ignore broken local storage */
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    loadCompanyProfile().then((p) => {
      if (!mounted) return;
      setCompany(p);
      setCompanyLoaded(true);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const loadVendors = async () => {
    const res = await getVendorOptionsForPO();
    const list = Array.isArray(res?.data) ? res.data : [];
    setVendors(list);
    return list;
  };

  // Campaigns & vendors
  useEffect(() => {
    let mounted = true;
    (async () => {
      const [cRes, vRes] = await Promise.allSettled([getCampaignOptionsForPO(), loadVendors()]);
      if (!mounted) return;
      if (cRes.status === 'fulfilled') {
        setCampaigns(Array.isArray(cRes.value?.data) ? cRes.value.data : []);
      }
      if (cRes.status === 'rejected' || vRes.status === 'rejected') {
        setOptionsError('Could not load the campaign / vendor lists. Refresh the page to try again.');
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // Editing an existing PO
  useEffect(() => {
    if (!order) return;

    if (order.poDate) setPoDate(String(order.poDate).slice(0, 10));

    if (order.campaignId && typeof order.campaignId === 'object') {
      setCampaignId(order.campaignId._id || '');
      setCampaignQuery(order.campaignId.name || order.campaignName || '');
    } else if (order.campaignId) {
      setCampaignId(String(order.campaignId));
      setCampaignQuery(order.campaignName || '');
    } else if (order.campaignName) {
      setCampaignQuery(order.campaignName);
    }

    if (order.vendorId && typeof order.vendorId === 'object') {
      setVendorId(order.vendorId._id || '');
      setVendorQuery(order.vendorId.name || order.vendorName || '');
    } else if (order.vendorId) {
      setVendorId(String(order.vendorId));
      setVendorQuery(order.vendorName || '');
    }

    if (order.placeOfSupply) setPlaceOfSupply(order.placeOfSupply);
    if (order.vendorAddress) setVendorAddress(order.vendorAddress);
    if (order.vendorGstin) setVendorGstin(order.vendorGstin);
    if (order.termsAndConditions?.length) setTerms(order.termsAndConditions);


    if (order.lineItems?.length) setRows(order.lineItems.map(rowFromSaved));
  }, [order]);

  /* ---------------------------------------------------------------- Campaign */

  const filteredCampaigns = useMemo(() => {
    const q = campaignQuery.trim().toLowerCase();
    if (!q || campaignId) return campaigns;
    return campaigns.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.campaignCode || '').toLowerCase().includes(q) ||
        (c.clientName || '').toLowerCase().includes(q) ||
        (c.city || '').toLowerCase().includes(q),
    );
  }, [campaigns, campaignQuery, campaignId]);

  const pickCampaign = (c: CampaignOption) => {
    setCampaignId(c._id);
    setCampaignQuery(c.name);
    setCampaignOpen(false);
    // Fill the rest of the PO from the campaign
    if (!placeOfSupply.trim()) {
      const place = [c.city, c.state].filter(Boolean).join(', ');
      if (place) setPlaceOfSupply(place);
    }
  };

  /* ------------------------------------------------------------------ Vendor */

  const filteredVendors = useMemo(() => {
    const q = vendorQuery.trim().toLowerCase();
    if (!q || vendorId) return vendors;
    return vendors.filter(
      (v) =>
        v.name.toLowerCase().includes(q) ||
        (v.city || '').toLowerCase().includes(q) ||
        (v.state || '').toLowerCase().includes(q) ||
        (v.gstin || '').toLowerCase().includes(q),
    );
  }, [vendors, vendorQuery, vendorId]);

  const selectedVendor = useMemo(() => vendors.find((v) => v._id === vendorId) || null, [vendors, vendorId]);

  const pickVendor = (v: VendorOption) => {
    setVendorId(v._id);
    setVendorQuery(v.name);
    setVendorAddress(v.address || [v.city, v.state].filter(Boolean).join(', '));
    setVendorGstin(v.gstin || '');
    setVendorOpen(false);
  };

  /** "Add vendor" popup submit: create the vendor, upload its documents, then select it. */
  const handleCreateVendor = async (data: VendorFormData, extras: VendorFormExtras) => {
    setCreatingVendor(true);
    try {
      const res = await createVendorForPO(toVendorPayload(data) as Record<string, unknown>);
      const created = res.data;
      let notice = `Vendor "${created.name}" added and selected.`;
      if (extras.files.length) {
        try {
          await uploadVendorDocumentsForPO(created._id, extras.files);
        } catch {
          notice += ' Its documents could not be uploaded — add them from the Vendors page later.';
        }
      }
      const list = await loadVendors().catch(() => [] as VendorOption[]);
      const option =
        list.find((v) => v._id === created._id) ||
        ({
          _id: created._id,
          name: created.name,
          city: created.citiesServed?.[0] || '',
          state: created.state || '',
          address: [created.citiesServed?.[0], created.state].filter(Boolean).join(', '),
          gstin: created.gstNumber || '',
        } as VendorOption);
      pickVendor(option);
      setVendorNotice(notice);
      return true;
    } finally {
      setCreatingVendor(false);
    }
  };

  /* ----------------------------------------------------------- Place of supply */

  const savePlaceOfSupply = (place: string) => {
    const trimmed = place.trim();
    if (!trimmed) return;
    setSavedPlaces((prev) => {
      if (prev.some((p) => p.toLowerCase() === trimmed.toLowerCase())) return prev;
      const updated = [trimmed, ...prev];
      try {
        localStorage.setItem(PLACES_STORAGE_KEY, JSON.stringify(updated));
      } catch {
        /* ignore */
      }
      return updated;
    });
  };

  const removeSavedPlace = (placeToRemove: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSavedPlaces((prev) => {
      const updated = prev.filter((p) => p.toLowerCase() !== placeToRemove.toLowerCase());
      try {
        localStorage.setItem(PLACES_STORAGE_KEY, JSON.stringify(updated));
      } catch {
        /* ignore */
      }
      return updated;
    });
  };

  const filteredPlacesOfSupply = useMemo(() => {
    const q = placeOfSupply.trim().toLowerCase();
    if (!q) return savedPlaces;
    return savedPlaces.filter((p) => p.toLowerCase().includes(q));
  }, [savedPlaces, placeOfSupply]);

  /* ------------------------------------------------------------------- Items */

  const handleSitesSaved = (lines: SiteInvoiceLine[]) => {
    if (siteModalMode === 'edit') {
      setRows(lines.map(rowFromSite));
      setSiteNotice(
        lines.length
          ? `Items updated — ${lines.length} item${lines.length === 1 ? '' : 's'} on the PO.`
          : 'All items removed from the PO.',
      );
      return;
    }
    setRows((prev) => [...prev, ...lines.map(rowFromSite)]);
    setSiteNotice(`${lines.length} item${lines.length === 1 ? '' : 's'} added to the PO.`);
  };

  const calc = useMemo(() => {
    const lines = rows.map((r) => {
      // Qty × Rate gives back the typed full price; the discount is for the whole line.
      const gross = round2(r.quantity * r.rateRupees);
      const taxable = Math.max(0, round2(gross - r.discountRupees));
      const tax = round2((taxable * r.taxPercent) / 100);
      return { gross, taxable, tax };
    });
    const gross = round2(lines.reduce((a, l) => a + l.gross, 0));
    const discount = round2(rows.reduce((a, r) => a + r.discountRupees, 0));
    const subtotal = round2(lines.reduce((a, l) => a + l.taxable, 0));
    const tax = round2(lines.reduce((a, l) => a + l.tax, 0));
    const taxRows = taxBreakdown(rows.map((r, i) => ({ rate: r.taxPercent, type: r.taxType, tax: lines[i].tax })));
    const beforeRound = round2(subtotal + tax);
    const typed = Number(roundOffTyped);
    const roundOff = roundOffAuto ? autoRoundOff(beforeRound) : Number.isFinite(typed) ? round2(typed) : 0;
    return { lines, gross, discount, subtotal, tax, taxRows, beforeRound, roundOff, total: round2(beforeRound + roundOff) };
  }, [rows, roundOffAuto, roundOffTyped]);

  /* ------------------------------------------------------------------ Terms */

  const handleUpdateTerm = (index: number, val: string) =>
    setTerms((prev) => prev.map((t, i) => (i === index ? val : t)));

  /* ------------------------------------------------------------------- Save */

  /** First field that the server would reject, as a message for the user; null when all is fine. */
  const findSaveProblem = (): string | null => {
    if (!campaignId) {
      const name = campaignQuery.trim();
      if (name.length < 2) return 'The new campaign name must be at least 2 characters.';
      if (name.length > 150) return 'The new campaign name can be at most 150 characters.';
      const [city = '', ...stateParts] = placeOfSupply.split(',').map((s) => s.trim());
      if (city.length > 80) return 'The city in Place of Supply can be at most 80 characters.';
      if (stateParts.join(', ').length > 80) return 'The state in Place of Supply can be at most 80 characters.';
    }
    if (placeOfSupply.trim().length > 120) return 'Place of Supply can be at most 120 characters.';
    if (vendorAddress.trim().length > 500) return 'Vendor address can be at most 500 characters.';
    if (vendorGstin.trim().length > 20) return 'Vendor GSTIN can be at most 20 characters.';
    if (isPI && vendorInvoiceNumber.trim().length > 60) return 'Vendor invoice number can be at most 60 characters.';

    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      const label = `Item ${i + 1}${r.name ? ` (${r.name.slice(0, 40)})` : ''}`;
      if ((r.name || '').trim().length > 200) return `${label}: the item name can be at most 200 characters.`;
      if ((r.description || '').trim().length > 500) return `${label}: the description can be at most 500 characters.`;
      if ((r.hsn || '').trim().length > 20) return `${label}: HSN/SAC can be at most 20 characters.`;
      if (!Number.isFinite(r.quantity) || r.quantity < 0) return `${label}: quantity cannot be negative.`;
      if (!Number.isFinite(r.rateRupees) || r.rateRupees < 0) return `${label}: rate cannot be negative.`;
      if (!Number.isFinite(r.discountRupees) || r.discountRupees < 0) return `${label}: discount cannot be negative.`;
      if (!Number.isFinite(r.taxPercent) || r.taxPercent < 0 || r.taxPercent > 100) {
        return `${label}: tax must be between 0% and 100%.`;
      }
    }

    if (!Number.isFinite(calc.roundOff) || Math.abs(calc.roundOff) > 1000) {
      return 'Round Off must be between -1000 and 1000.';
    }

    const filledTerms = terms.filter((t) => t.trim().length > 0);
    if (filledTerms.length > 30) return 'At most 30 terms & conditions are allowed.';
    const longTerm = filledTerms.findIndex((t) => t.trim().length > 500);
    if (longTerm >= 0) return `Term ${longTerm + 1} can be at most 500 characters.`;

    return null;
  };

  const handleSave = async (issueImmediately: boolean) => {
    setError('');

    // Vendor: must be one from the list (or just added)
    let vId = vendorId;
    if (!vId && vendorQuery.trim()) {
      const exact = vendors.find((v) => v.name.toLowerCase() === vendorQuery.trim().toLowerCase());
      if (exact) vId = exact._id;
    }
    if (!vId) {
      setError(
        canAddVendor
          ? 'Select a vendor from the list, or use "+ Add vendor" to create a new one.'
          : 'Select a vendor from the list.',
      );
      return;
    }

    if (!campaignId && !campaignQuery.trim()) {
      setError('Select a campaign, or type a new campaign name.');
      return;
    }

    if (!rows.length) {
      setError('Add at least one item (Add Item).');
      return;
    }

    // Same limits the server checks (purchase-order.validator.ts), caught here with a clear message.
    const problem = findSaveProblem();
    if (problem) {
      setError(problem);
      return;
    }

    // A typed campaign that doesn't exist yet is created with the PO. Its details come
    // from the PO itself: city / state from Place of Supply, dates from the items.
    let newCampaign: PurchaseOrderFormData['newCampaign'];
    if (!campaignId) {
      const [city = '', ...stateParts] = placeOfSupply.split(',').map((s) => s.trim());
      if (city.length < 2) {
        setError('Enter the Place of Supply (city, state) — the new campaign is created in that city.');
        return;
      }
      const { startDate, endDate } = campaignDatesFrom(rows, poDate);
      newCampaign = {
        name: campaignQuery.trim(),
        // A PO has no client of its own; the campaign name stands in until Sales / Ops link one.
        clientName: campaignQuery.trim(),
        city,
        state: stateParts.join(', ').replace(/\s*\(\d+\)\s*$/, ''),
        startDate,
        endDate,
      };
    }

    const lineItems: PurchaseOrderLineItem[] = rows.map((r, i) => {
      const days = siteDays(r.site);
      const customDates = r.site.hasCustomDates && r.site.startDate && r.site.endDate;
      return {
        item: r.name,
        service: r.name,
        description: r.description,
        hsn: r.hsn,
        qty: r.quantity,
        unit: 'Nos',
        // Per unit, kept precise so Qty × Rate gives back the typed price.
        rate: Math.round(r.rateRupees * 1e6) / 1e6,
        discount: r.discountRupees,
        tax: r.taxPercent,
        taxType: r.taxType,
        amount: calc.lines[i].taxable,
        ...(days ? { days } : {}),
        ...(customDates ? { from: r.site.startDate, to: r.site.endDate } : {}),
        site: { ...r.site },
      };
    });

    if (placeOfSupply.trim()) savePlaceOfSupply(placeOfSupply.trim());

    const payload: PurchaseOrderFormData = {
      ...(isPI && !order ? { documentType: 'purchase_invoice' as const } : {}),
      ...(isPI ? { vendorInvoiceNumber: vendorInvoiceNumber.trim() } : {}),
      poDate,
      vendorId: vId,
      vendorName: vendorQuery.trim(),
      campaignId: campaignId || undefined,
      campaignName: campaignQuery.trim(),
      newCampaign,
      placeOfSupply: placeOfSupply.trim(),
      vendorAddress: vendorAddress.trim(),
      vendorGstin: vendorGstin.trim(),
      lineItems,
      subtotal: calc.subtotal,
      gstAmount: calc.tax,
      roundOff: calc.roundOff,
      totalAmount: calc.total,
      termsAndConditions: terms.filter((t) => t.trim().length > 0),
    };

    const res = await onSubmit(payload, issueImmediately);
    if (res && typeof res === 'object') onSuccess(res);
  };

  /* ------------------------------------------------------------------ Render */

  const details = company?.details;
  const billFromName = details?.legalName || company?.name || 'Media Octus';
  const billFromLines = company?.defaultOffice.addressLines ?? [];

  return (
    <div className="space-y-6">
      {/* Top Header Bar */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-gray-200 pb-5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack || onClose}
            className="flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-gray-700 shadow-xs hover:bg-gray-50 transition"
          >
            <ArrowLeft className="h-4 w-4" />
            Back
          </button>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">
              {order ? `Edit ${docLabel}` : `Create ${docLabel}`}
            </h1>
            <p className="text-xs text-gray-500">Campaign, vendor and media items</p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {order && order.status !== 'Draft' ? (
            // Already issued: save the edit and keep its status (the change goes on the audit trail).
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSave(false)}
              className="rounded-xl bg-[#A8333B] px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-[#8B2424] transition disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          ) : (
          <>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave(false)}
            className="rounded-xl border border-gray-300 bg-white px-5 py-2.5 text-sm font-semibold text-gray-700 shadow-xs hover:bg-gray-50 transition disabled:opacity-50"
          >
            Save as Draft
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave(true)}
            className="rounded-xl bg-[#A8333B] px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-[#8B2424] transition disabled:opacity-50"
          >
            {saving ? 'Saving...' : isPI ? 'Save Purchase Invoice' : 'Issue Purchase Order'}
          </button>
          </>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">{error}</div>
      )}
      {optionsError && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-800">
          {optionsError}
        </div>
      )}

      {/* 3 Top Cards Grid */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
        {/* Bill From — Company settings, read-only */}
        <div className="rounded-2xl border border-gray-200 bg-gray-50/60 p-5 shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-gray-400">Bill From</p>
            <span
              className="inline-flex items-center gap-1 text-[10px] font-semibold text-gray-400"
              title="Set by an admin in Settings → Company settings"
            >
              <Lock className="h-3 w-3" /> Company settings
            </span>
          </div>

          {!companyLoaded ? (
            <p className="text-xs text-gray-400">Loading company details…</p>
          ) : (
            <>
              <h2 className="flex items-center gap-1.5 text-base font-bold text-gray-900">
                <Building2 className="h-4 w-4 text-[#A8333B]" />
                {billFromName}
              </h2>
              <div className="mt-1 text-xs text-gray-600 leading-relaxed">
                {billFromLines.map((l, i) => (
                  <p key={i}>{l}</p>
                ))}
              </div>
              <dl className="mt-2.5 grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-xs">
                {(
                  [
                    ['GSTIN', details?.gstin, true],
                    ['PAN', details?.pan, true],
                    ['Email', details?.email, false],
                    ['Phone', details?.phone, false],
                  ] as const
                ).map(([label, value, mono]) => (
                  <div key={label} className="contents">
                    <dt className="font-semibold text-gray-700">{label} :</dt>
                    <dd className={value ? `text-gray-800 ${mono ? 'font-mono' : ''}` : 'italic text-gray-400'}>
                      {value || 'Not set'}
                    </dd>
                  </div>
                ))}
              </dl>
              {(!details?.gstin || !details?.email) && (
                <p className="mt-2 text-[11px] text-amber-700">
                  Missing details are added by an admin in Settings → Company settings.
                </p>
              )}
            </>
          )}
        </div>

        {/* Ship From (Vendor Address) */}
        <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-gray-400">Ship From (Vendor Address)</p>
            <button
              type="button"
              onClick={() => setIsEditingVendorAddr(!isEditingVendorAddr)}
              className="text-xs font-semibold text-[#A8333B] hover:underline"
            >
              {isEditingVendorAddr ? 'Done' : 'Change'}
            </button>
          </div>

          <h2 className="mt-2 text-base font-bold text-gray-900 truncate">
            {selectedVendor?.name || vendorQuery || 'Vendor Name'}
          </h2>

          {isEditingVendorAddr ? (
            <div className="mt-2 space-y-2">
              <textarea
                rows={2}
                value={vendorAddress}
                onChange={(e) => setVendorAddress(e.target.value)}
                placeholder="Vendor Address"
                className="w-full text-xs text-gray-800 leading-relaxed border border-gray-200 rounded-lg p-2 outline-none focus:border-[#A8333B] resize-none"
              />
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-gray-700">GSTIN :</span>
                <input
                  type="text"
                  value={vendorGstin}
                  onChange={(e) => setVendorGstin(e.target.value.toUpperCase())}
                  placeholder="Enter GSTIN"
                  className="flex-1 rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-mono text-gray-800 outline-none focus:border-[#A8333B]"
                />
              </div>
            </div>
          ) : (
            <>
              <p className="mt-1 text-xs text-gray-600 leading-relaxed whitespace-pre-line">
                {vendorAddress || <span className="text-gray-400 italic">No address specified</span>}
              </p>
              <p className="mt-2 text-xs text-gray-700">
                <span className="font-semibold text-gray-900">GSTIN :</span>{' '}
                <span className="font-mono text-gray-800 font-medium">
                  {vendorGstin || <span className="text-gray-400 italic font-normal">Not specified</span>}
                </span>
              </p>
            </>
          )}
        </div>

        {/* PO Details */}
        <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-xs">
          <p className="text-xs font-semibold uppercase tracking-wider text-gray-400">{docLabel} Details</p>
          <div className="mt-3 space-y-3">
            <div>
              <label className="block text-xs font-semibold text-gray-700">{isPI ? 'Invoice Number' : 'PO Number'}</label>
              <div className="mt-1 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-xs font-semibold text-gray-600">
                {(isPI ? order?.purchaseInvoiceNumber : order?.poNumber) || 'Auto-generated when saved'}
              </div>
            </div>
            {isPI && (
              <div>
                <label className="block text-xs font-semibold text-gray-700">Vendor Invoice No.</label>
                <input
                  value={vendorInvoiceNumber}
                  onChange={(e) => setVendorInvoiceNumber(e.target.value)}
                  placeholder="As on the vendor's bill"
                  maxLength={60}
                  className="mt-1 w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-medium text-gray-800 focus:border-[#A8333B] outline-none"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-gray-700">
                {isPI ? 'Invoice Date' : 'PO Date'} <span className="text-red-500">*</span>
              </label>
              <input
                type="date"
                value={poDate}
                onChange={(e) => setPoDate(e.target.value)}
                className="mt-1 w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-medium text-gray-800 focus:border-[#A8333B] outline-none"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Campaign, Vendor, Place of Supply */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
        {/* Campaign */}
        <div ref={campaignRef} className="relative">
          <label className="mb-1.5 block text-xs font-bold text-gray-700">
            Campaign <span className="text-red-500">*</span>
          </label>
          <div className="relative">
            <input
              type="text"
              value={campaignQuery}
              onChange={(e) => {
                setCampaignQuery(e.target.value);
                setCampaignId('');
                setCampaignOpen(true);
              }}
              onFocus={() => setCampaignOpen(true)}
              placeholder="Search campaigns or type a new one…"
              className={`${fieldCls} pr-16`}
            />
            {campaignQuery && (
              <button
                type="button"
                title="Clear"
                onClick={() => {
                  setCampaignQuery('');
                  setCampaignId('');
                }}
                className="absolute right-9 top-3 text-gray-300 hover:text-gray-600"
              >
                <X className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setCampaignOpen(!campaignOpen)}
              className="absolute right-3 top-3 text-gray-400 hover:text-gray-600"
            >
              <ChevronDown className="h-4 w-4" />
            </button>
          </div>

          {campaignOpen && (
            <div className="absolute left-0 right-0 z-30 mt-1 max-h-64 overflow-y-auto rounded-xl border border-gray-200 bg-white p-1 shadow-xl">
              <div className="px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-gray-400">
                Campaigns ({filteredCampaigns.length})
              </div>
              {filteredCampaigns.map((c) => (
                <button
                  key={c._id}
                  type="button"
                  onClick={() => pickCampaign(c)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs transition hover:bg-[#FDE8E8] ${
                    c._id === campaignId ? 'bg-[#FDE8E8] text-[#A8333B]' : 'text-gray-800'
                  }`}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{c.name}</span>
                    <span className="block truncate text-[11px] text-gray-400">
                      {[c.campaignCode, c.clientName, c.city].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  {c._id === campaignId && <Check className="h-3.5 w-3.5 shrink-0" />}
                </button>
              ))}
              {!filteredCampaigns.length && (
                <div className="px-3 py-2 text-xs text-gray-500">
                  {campaignQuery.trim() ? (
                    <>
                      No campaign matches. <span className="font-semibold">&quot;{campaignQuery.trim()}&quot;</span>{' '}
                      will be created as a new campaign when you save, in the Place of Supply city, with
                      the items&apos; dates.
                    </>
                  ) : (
                    'No campaigns yet. Type a name to create a new one.'
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Vendor */}
        <div ref={vendorRef} className="relative">
          <div className="mb-1.5 flex items-center justify-between">
            <label className="block text-xs font-bold text-gray-700">
              Vendor <span className="text-red-500">*</span>
            </label>
            {canAddVendor && (
              <button
                type="button"
                onClick={() => {
                  setVendorNotice(null);
                  setVendorModalOpen(true);
                }}
                className="inline-flex items-center gap-1 text-xs font-bold text-[#A8333B] hover:underline"
              >
                <Plus className="h-3.5 w-3.5" /> Add vendor
              </button>
            )}
          </div>
          <div className="relative">
            <input
              type="text"
              value={vendorQuery}
              onChange={(e) => {
                setVendorQuery(e.target.value);
                setVendorId('');
                setVendorOpen(true);
              }}
              onFocus={() => setVendorOpen(true)}
              placeholder="Search vendors by name, city or GSTIN…"
              className={`${fieldCls} pr-10`}
            />
            <button
              type="button"
              onClick={() => setVendorOpen(!vendorOpen)}
              className="absolute right-3 top-3 text-gray-400 hover:text-gray-600"
            >
              <ChevronDown className="h-4 w-4" />
            </button>
          </div>
          {vendorNotice && <p className="mt-1 text-[11px] font-semibold text-emerald-700">{vendorNotice}</p>}

          {vendorOpen && (
            <div className="absolute left-0 right-0 z-30 mt-1 max-h-64 overflow-y-auto rounded-xl border border-gray-200 bg-white p-1 shadow-xl">
              <div className="px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-gray-400">
                Vendors ({filteredVendors.length})
              </div>
              {filteredVendors.map((v) => (
                <button
                  key={v._id}
                  type="button"
                  onClick={() => pickVendor(v)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-gray-800 hover:bg-[#FDE8E8] hover:text-[#A8333B] transition"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{v.name}</span>
                    <span className="block truncate text-[11px] text-gray-400">
                      {v.address || [v.city, v.state].filter(Boolean).join(', ')}
                    </span>
                  </span>
                  {v.gstin && <span className="shrink-0 text-[10px] text-gray-400 font-mono">{v.gstin}</span>}
                </button>
              ))}
              {!filteredVendors.length && (
                <div className="px-3 py-2 text-xs text-gray-500">
                  No vendor matches.{' '}
                  {canAddVendor && (
                    <button
                      type="button"
                      onClick={() => {
                        setVendorOpen(false);
                        setVendorModalOpen(true);
                      }}
                      className="font-bold text-[#A8333B] hover:underline"
                    >
                      + Add vendor
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Place of Supply */}
        <div ref={posRef} className="relative">
          <div className="flex items-center justify-between mb-1.5">
            <label className="block text-xs font-bold text-gray-700">
              Place of Supply (City &amp; State) <span className="text-red-500">*</span>
            </label>
            {savedPlaces.length > 0 && <span className="text-[11px] text-gray-400">{savedPlaces.length} saved</span>}
          </div>
          <div className="relative">
            <input
              type="text"
              value={placeOfSupply}
              onChange={(e) => {
                setPlaceOfSupply(e.target.value);
                setPosOpen(true);
              }}
              onFocus={() => {
                if (savedPlaces.length > 0) setPosOpen(true);
              }}
              placeholder="e.g. Indore, Madhya Pradesh"
              className={`${fieldCls} pr-10`}
            />
            <button
              type="button"
              onClick={() => setPosOpen(!posOpen)}
              className="absolute right-3 top-3 text-gray-400 hover:text-gray-600"
            >
              <MapPin className="h-4 w-4" />
            </button>
          </div>

          {posOpen && (
            <div className="absolute left-0 right-0 z-30 mt-1 max-h-56 overflow-y-auto rounded-xl border border-gray-200 bg-white p-1 shadow-xl">
              <div className="px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-gray-400">
                Saved Places of Supply
              </div>
              {filteredPlacesOfSupply.map((place) => {
                const isSelected = placeOfSupply.toLowerCase() === place.toLowerCase();
                return (
                  <div
                    key={place}
                    onClick={() => {
                      setPlaceOfSupply(place);
                      setPosOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition cursor-pointer ${
                      isSelected ? 'bg-[#FDE8E8] text-[#A8333B] font-bold' : 'text-gray-800 hover:bg-gray-50'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <MapPin className="h-3.5 w-3.5 text-gray-400" />
                      {place}
                    </span>
                    <button
                      type="button"
                      title="Remove from saved suggestions"
                      onClick={(e) => removeSavedPlace(place, e)}
                      className="text-gray-300 hover:text-red-500 p-1 rounded"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
              {!filteredPlacesOfSupply.length && (
                <div className="px-3 py-2 text-xs text-gray-500 italic">
                  {placeOfSupply.trim()
                    ? `"${placeOfSupply}" will be saved once you save the PO.`
                    : 'No saved places yet. Type city & state.'}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Items / Media Services */}
      <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-xs">
        <div className="flex items-center justify-between border-b border-gray-100 p-5">
          <div>
            <h2 className="text-base font-bold text-gray-900">Items / Media Services</h2>
            {siteNotice && <p className="mt-0.5 text-[11px] font-semibold text-emerald-700">{siteNotice}</p>}
          </div>
          <button
            type="button"
            onClick={() => {
              setSiteNotice(null);
              setSiteModalMode('add');
            }}
            className="flex items-center gap-1.5 rounded-xl border border-[#A8333B] bg-white px-4 py-2 text-xs font-bold text-[#A8333B] hover:bg-[#FDE8E8] transition"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Item
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="border-b border-gray-200 bg-gray-50/80 text-[11px] font-bold uppercase tracking-wider text-gray-500">
              <tr>
                <th className="px-4 py-3 text-center w-12">No.</th>
                <th className="px-4 py-3 min-w-[220px]">Items</th>
                <th className="px-4 py-3 w-24">HSN/SAC</th>
                <th className="px-4 py-3 w-16 text-right">Qty</th>
                <th className="px-4 py-3 w-28 text-right">Rate (₹)</th>
                <th className="px-4 py-3 w-28 text-right">Discount (₹)</th>
                <th className="px-4 py-3 w-36">Tax</th>
                <th className="px-4 py-3 w-32 text-right">Amount (₹)</th>
                <th className="px-4 py-3 w-20 text-center">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 text-sm">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-sm text-gray-500">
                    No site is selected yet.{' '}
                    <button
                      type="button"
                      onClick={() => setSiteModalMode('add')}
                      className="font-bold text-[#A8333B] hover:underline"
                    >
                      Add Item
                    </button>
                  </td>
                </tr>
              ) : (
                rows.map((r, index) => (
                  <tr key={index} className="transition hover:bg-gray-50/50">
                    <td className="px-4 py-3.5 text-center font-bold text-gray-500">{index + 1}</td>
                    <td className="px-4 py-3.5">
                      <p className="font-semibold text-gray-900">{r.name}</p>
                      {r.description && <p className="mt-0.5 whitespace-pre-line text-xs text-gray-500">{r.description}</p>}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-gray-600">{r.hsn || '—'}</td>
                    <td className="px-4 py-3.5 text-right text-xs font-semibold text-gray-800">{r.quantity}</td>
                    <td className="px-4 py-3.5 text-right text-xs font-semibold text-gray-800">
                      {rupees(r.rateRupees)}
                      {r.quantity > 1 && (
                        <p className="text-[10px] font-normal text-gray-400">
                          × {r.quantity} = {rupees(calc.lines[index]?.gross ?? 0)}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-right text-xs text-gray-700">
                      {r.discountRupees ? rupees(r.discountRupees) : '—'}
                    </td>
                    <td className="px-4 py-3.5">
                      <p className="text-xs font-semibold text-gray-800">{taxLabel(r.taxPercent, r.taxType)}</p>
                      <p className="text-[10px] text-gray-400">{taxSplitText(r.taxPercent, r.taxType)}</p>
                    </td>
                    <td className="px-4 py-3.5 text-right font-bold text-gray-900">
                      {rupees(calc.lines[index]?.taxable ?? 0)}
                      <p className="text-[10px] font-normal text-gray-400">
                        + tax {rupees(calc.lines[index]?.tax ?? 0)}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-center">
                      <button
                        type="button"
                        onClick={() => {
                          setSiteNotice(null);
                          setSiteModalMode('edit');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-semibold text-gray-700 hover:border-[#A8333B] hover:text-[#A8333B] transition"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Terms on the left, totals on the right */}
        <div className="grid grid-cols-1 gap-6 border-t border-gray-200 p-6 md:grid-cols-2">
          <div className="space-y-4">
            <div className="rounded-xl border border-gray-200 p-3.5 bg-white">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setShowTerms(!showTerms)}
                  className="flex items-center gap-1 text-xs font-bold text-[#A8333B]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Terms &amp; Conditions
                </button>
                {showTerms && (
                  <button
                    type="button"
                    onClick={() => setTerms((prev) => [...prev, ''])}
                    className="text-[11px] font-semibold text-gray-500 hover:text-gray-800"
                  >
                    + Add Condition
                  </button>
                )}
              </div>
              {showTerms && (
                <div className="mt-2.5 space-y-2">
                  {terms.map((term, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <span className="text-xs font-bold text-gray-400 w-4">{i + 1}.</span>
                      <input
                        type="text"
                        value={term}
                        onChange={(e) => handleUpdateTerm(i, e.target.value)}
                        placeholder="Condition"
                        className="flex-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs text-gray-700 outline-none focus:border-[#A8333B]"
                      />
                      <button
                        type="button"
                        onClick={() => setTerms((prev) => prev.filter((_, idx) => idx !== i))}
                        className="text-gray-300 hover:text-red-500 text-xs"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Summary & calculations */}
          <div className="flex flex-col justify-end items-end">
            <div className="w-full max-w-sm space-y-2 rounded-xl bg-gray-50/70 p-4 border border-gray-200">
              <p className="text-xs font-bold uppercase tracking-wider text-gray-500">Summary &amp; Calculations</p>
              <div className="flex items-center justify-between text-xs text-gray-600">
                <span className="font-medium">Sub Total (Qty × Rate)</span>
                <span className="font-semibold text-gray-900">{rupees(calc.gross)}</span>
              </div>
              <div className="flex items-center justify-between text-xs text-gray-600">
                <span className="font-medium">Discount (−)</span>
                <span className="font-semibold text-gray-900">{calc.discount > 0 ? `−${rupees(calc.discount)}` : rupees(0)}</span>
              </div>
              <div className="flex items-center justify-between text-xs text-gray-600">
                <span className="font-medium">Taxable Amount</span>
                <span className="font-semibold text-gray-900">{rupees(calc.subtotal)}</span>
              </div>
              {calc.taxRows.map((t) => (
                <div key={t.label} className="flex items-center justify-between pl-3 text-xs text-gray-500">
                  <span>{t.label}</span>
                  <span>{rupees(t.amount)}</span>
                </div>
              ))}
              <div className="flex items-center justify-between text-xs text-gray-600">
                <span className="font-medium">Total Tax (+)</span>
                <span className="font-semibold text-gray-900">{rupees(calc.tax)}</span>
              </div>
              <div className="flex items-center justify-between text-xs text-gray-600">
                <span className="font-medium">Amount before Round Off</span>
                <span className="font-semibold text-gray-900">{rupees(calc.beforeRound)}</span>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs text-gray-600">
                <span className="flex items-center gap-2 font-medium">
                  Round Off (±)
                  <label className="inline-flex items-center gap-1 text-[11px] font-normal text-gray-500">
                    <input
                      type="checkbox"
                      checked={roundOffAuto}
                      onChange={(e) => {
                        setRoundOffAuto(e.target.checked);
                        if (!e.target.checked) setRoundOffTyped(String(calc.roundOff));
                      }}
                      className="h-3.5 w-3.5 accent-[#A8333B]"
                    />
                    Auto
                  </label>
                </span>
                {roundOffAuto ? (
                  <span className="font-semibold text-gray-900">{signedRupees(calc.roundOff)}</span>
                ) : (
                  <input
                    type="number"
                    step="0.01"
                    value={roundOffTyped}
                    onChange={(e) => setRoundOffTyped(e.target.value)}
                    className="h-7 w-24 rounded-md border border-gray-300 bg-white px-2 text-right text-xs font-semibold text-gray-900 outline-none focus:border-[#A8333B]"
                    aria-label="Round off"
                  />
                )}
              </div>
              <div className="border-t border-gray-200 pt-2 flex items-center justify-between">
                <span className="text-sm font-bold text-gray-900">Total Amount</span>
                <span className="text-base font-bold text-[#A8333B]">{rupees(calc.total)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Add Item popup — the same site card as Create Sales / Proforma Invoice */}
      <AddSiteModal
        open={siteModalMode !== null}
        initialLines={siteModalMode === 'edit' ? rows.map((r) => r.site) : undefined}
        onClose={() => setSiteModalMode(null)}
        onAdd={handleSitesSaved}
      />

      {/* Add Vendor popup — same form as the Vendors page */}
      {vendorModalOpen && (
        <VendorForm
          vendor={null}
          variant="vendor"
          saving={creatingVendor}
          onClose={() => setVendorModalOpen(false)}
          onSubmit={handleCreateVendor}
        />
      )}
    </div>
  );
}
