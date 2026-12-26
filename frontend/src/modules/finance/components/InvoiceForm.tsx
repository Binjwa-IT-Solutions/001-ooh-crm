'use client';

import { useEffect, useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import {
  Plus,
  Trash2,
  Building2,
  Calendar,
  FileText,
  DollarSign,
  Calculator,
  ArrowLeft,
  Search,
  CheckCircle,
  AlertCircle,
  Clock,
  Sparkles,
  CreditCard,
  Pencil,
} from 'lucide-react';
import { invoicesApi, bankAccountsApi, partiesApi, type FinanceParty } from '../api';
import { PartyPicker, type PickedParty } from './PartyPicker';
import { AddSiteModal, toInvoiceLine, type SiteInvoiceLine, type SiteLine } from './AddSiteModal';
import { rateRoundingPaise, taxBreakdown, taxLabel, taxSplitText, type InvoiceTaxType } from '../tax';
import VendorForm, { type VendorFormExtras } from '@/modules/vendors/components/VendorForm';
import { toVendorPayload } from '@/modules/vendors/validation';
import type { VendorFormData } from '@/modules/vendors/types';
import { useAuth } from '@/shared/auth/auth-context';
import type { Invoice, InvoiceType, InvoiceStatus, BankAccount } from '../types';
import { RecentPricesWidget } from './RecentPricesWidget';
import { BankAccountModal } from './BankAccountModal';
import { api } from '@/shared/api/client';
import { formatCurrency, formatDate } from '../utils/formatters';
import { addDaysToDate, paymentTermsDays } from '../payment-terms';
import { DEFAULT_PLACE_OF_SUPPLY, placeOfSupplyFromGstin } from '@/shared/company';
import { quotationsApi } from '@/modules/quotations/api';

interface LineItemState {
  name: string;
  description: string;
  hsn: string;
  quantity: number;
  /** Not shown in the form any more; kept so older invoices keep their saved unit. */
  unit: string;
  discountRupees?: number;
  rateRupees: number;
  taxPercent: number | string;
  /** GST = CGST + SGST (half each); IGST = one inter-state tax. */
  taxType?: InvoiceTaxType;
  /**
   * Set when the line came from the "Add Site" popup. Such rows are read-only in
   * the table and are changed through the same popup (Edit action).
   */
  site?: SiteLine;
}

interface InvoiceFormProps {
  initialInvoice?: Invoice;
  defaultType?: InvoiceType;
  isEdit?: boolean;
  /** Same screen as the Proforma Invoice, but it saves a Quotation (Finance → Invoices → Quotations). */
  quotationMode?: boolean;
}


export function InvoiceForm({ initialInvoice, defaultType = 'sales_invoice', isEdit = false, quotationMode = false }: InvoiceFormProps) {
  const isQuote = quotationMode && !isEdit;
  const router = useRouter();
  const { hasPermission } = useAuth();
  // The Operations Manager (finance.create_proforma) may make Proforma Invoices only.
  const proformaOnly = !hasPermission('finance.manage');
  const canCreateParty = hasPermission('finance.manage') || hasPermission('finance.create_proforma');

  // Invoice basic info
  const [type, setType] = useState<InvoiceType>(
    initialInvoice?.type || (isQuote || proformaOnly ? 'proforma' : defaultType)
  );
  const [invoicePrefix, setInvoicePrefix] = useState(
    initialInvoice?.invoicePrefix || (proformaOnly || defaultType === 'proforma' ? 'PI-TEST' : 'INV-TEST')
  );
  const [invoiceNumber, setInvoiceNumber] = useState(initialInvoice?.invoiceNumber || '');
  const [status, setStatus] = useState<InvoiceStatus>(initialInvoice?.status || 'Draft');

  // Party info
  const [partyId, setPartyId] = useState<string | null>(initialInvoice?.partyId || null);
  const [partyName, setPartyName] = useState(initialInvoice?.partyName || '');
  const [billingAddress, setBillingAddress] = useState(initialInvoice?.billingAddress || '');
  const [shippingAddress, setShippingAddress] = useState(initialInvoice?.shippingAddress || '');
  // The selected party's permanent (GST) address — a lead's company address — for "Same as permanent address".
  const [permanentAddress, setPermanentAddress] = useState('');
  const [billingSameAsPermanent, setBillingSameAsPermanent] = useState(false);

  /** Point Billing Address at the party's permanent address, or let the user type a new one. */
  const applyBillingFromPermanent = (permanent: string, same: boolean, otherBilling = '') => {
    setPermanentAddress(permanent);
    const useSame = same && Boolean(permanent.trim());
    setBillingSameAsPermanent(useSame);
    setBillingAddress(useSame ? permanent : otherBilling);
  };
  const [gstin, setGstin] = useState(initialInvoice?.gstin || '');
  const [placeOfSupply, setPlaceOfSupply] = useState(initialInvoice?.placeOfSupply || DEFAULT_PLACE_OF_SUPPLY);
  const [contactPerson, setContactPerson] = useState(initialInvoice?.contactPerson || '');
  const [contactMobile, setContactMobile] = useState(initialInvoice?.contactMobile || '');
  const [contactEmail, setContactEmail] = useState(initialInvoice?.contactEmail || '');

  // Dates
  const [invoiceDate, setInvoiceDate] = useState<string>(
    initialInvoice?.invoiceDate ? initialInvoice.invoiceDate.split('T')[0] : new Date().toISOString().split('T')[0]
  );
  // Due Date = Invoice Date + the party's payment-term days (Net 30 → 30, Manual "60 days" → 60),
  // recalculated when either changes — until someone types a due date by hand (kept as typed).
  // A saved invoice opens with its saved due date, treated as typed.
  const [dueDateTyped, setDueDateTyped] = useState<string | null>(
    initialInvoice?.dueDate ? initialInvoice.dueDate.split('T')[0] : null
  );
  /** The selected party's payment terms text (for the hint), and its day count when it has one. */
  const [partyTerms, setPartyTerms] = useState<{ text: string; days: number | null } | null>(null);
  const defaultDueDays = isQuote ? 30 : type === 'proforma' ? 7 : 15;
  const dueDays = partyTerms?.days ?? defaultDueDays;
  const autoDueDate = addDaysToDate(invoiceDate, dueDays);
  const dueDate = dueDateTyped ?? autoDueDate;
  /** A new party: its terms decide the due date again (a typed date is dropped). */
  const applyPartyTerms = (terms?: string | null) => {
    const text = (terms ?? '').trim();
    setPartyTerms(text ? { text, days: paymentTermsDays(text) } : null);
    setDueDateTyped(null);
  };

  // Campaign
  const [campaignId, setCampaignId] = useState<string>(initialInvoice?.campaignId || '');

  // Line items (in Rupees for input, converted to paise on submit)
  const [items, setItems] = useState<LineItemState[]>(
    initialInvoice?.items?.length
      ? initialInvoice.items.map((i) => ({
          name: i.name,
          description: i.description || '',
          hsn: i.hsn || '',
          quantity: i.quantity || 1,
          unit: i.unit || 'Nos',
          discountRupees: (i.discount || 0) / 100,
          rateRupees: (i.rate || 0) / 100,
          taxPercent: i.taxPercent ?? 18,
          taxType: i.taxType === 'IGST' ? 'IGST' : 'GST',
        }))
      : // A new invoice starts with no lines: "No site is selected yet" until Add Item is used.
        []
  );

  // Active item index for recent prices widget
  const [activeItemIndex, setActiveItemIndex] = useState<number | null>(0);

  // Custom tax rows state: tracks which line items are using manual percentage input
  const [customTaxRows, setCustomTaxRows] = useState<Record<number, boolean>>(() => {
    const customTaxes: Record<number, boolean> = {};
    if (initialInvoice?.items?.length) {
      initialInvoice.items.forEach((item, idx) => {
        const taxVal = item.taxPercent !== undefined && item.taxPercent !== null ? item.taxPercent : 18;
        if (![0, 5, 12, 18, 28].includes(taxVal)) {
          customTaxes[idx] = true;
        }
      });
    }
    return customTaxes;
  });

  useEffect(() => {
    if (initialInvoice?.items?.length) {
      const customTaxes: Record<number, boolean> = {};
      initialInvoice.items.forEach((item, idx) => {
        const taxVal = item.taxPercent !== undefined && item.taxPercent !== null ? item.taxPercent : 18;
        if (![0, 5, 12, 18, 28].includes(taxVal)) {
          customTaxes[idx] = true;
        }
      });
      setCustomTaxRows(customTaxes);
    }
  }, [initialInvoice]);

  // Financial adjustments (in Rupees)
  const [discountRupees, setDiscountRupees] = useState<number>((initialInvoice?.discount || 0) / 100);
  const [additionalChargesRupees, setAdditionalChargesRupees] = useState<number>(
    (initialInvoice?.additionalCharges || 0) / 100
  );
  const [tcsRupees, setTcsRupees] = useState<number>((initialInvoice?.tcs || 0) / 100);
  const [roundOffRupees, setRoundOffRupees] = useState<number>((initialInvoice?.roundOff || 0) / 100);
  // Auto round-off: Round Off fills itself so the Total Invoice Amount is a whole rupee.
  // On for new invoices; for a saved one, on only if its total already was a whole rupee
  // (else it keeps the round-off it was saved with — tick Auto to switch).
  const [autoRoundOff, setAutoRoundOff] = useState<boolean>(
    initialInvoice ? (initialInvoice.totalAmount || 0) % 100 === 0 : true
  );

  // Bank & terms
  const [bankName, setBankName] = useState(initialInvoice?.bankDetails?.bankName || 'HDFC Bank');
  const [accountNumber, setAccountNumber] = useState(initialInvoice?.bankDetails?.accountNumber || '50200088991122');
  const [ifsc, setIfsc] = useState(initialInvoice?.bankDetails?.ifsc || 'HDFC0000123');
  const [branch, setBranch] = useState(initialInvoice?.bankDetails?.branch || 'Bandra West, Mumbai');
  const [accountHolderName, setAccountHolderName] = useState(
    initialInvoice?.bankDetails?.accountHolderName || 'Media Octus Pvt Ltd'
  );
  const [termsAndConditions, setTermsAndConditions] = useState(
    initialInvoice?.termsAndConditions ||
      '1. Payment due within the stipulated due date.\n2. Invoices overdue beyond 15 days will incur 18% p.a. interest.\n3. All disputes subject to Indore jurisdiction.'
  );
  const [notes, setNotes] = useState(initialInvoice?.notes || '');
  const [editNote, setEditNote] = useState('');

  // Dropdown lists
  const [campaigns, setCampaigns] = useState<
    Array<{
      id: string;
      _id?: string;
      name: string;
      campaignCode?: string;
      clientName?: string;
      leadId?: string | { _id?: string; companyName?: string } | null;
      /** Site cards saved on the campaign (Add Site popup). */
      siteItems?: SiteLine[];
    }>
  >([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [selectedBankAccountId, setSelectedBankAccountId] = useState<string>('');
  const [bankModalOpen, setBankModalOpen] = useState(false);
  // "Create party" popup; bumping the version reloads the client search list
  const [partyListVersion, setPartyListVersion] = useState(0);
  // "Add Site" popup in Items & Bill of Services
  // null = closed; 'add' = Quick Add (new sites); 'edit' = Edit action (all site rows)
  const [siteModalMode, setSiteModalMode] = useState<'add' | 'edit' | null>(null);
  const [siteNotice, setSiteNotice] = useState<string | null>(null);
  const [partyModalOpen, setPartyModalOpen] = useState(false);
  const [creatingParty, setCreatingParty] = useState(false);
  const [partyNotice, setPartyNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchBankAccounts = () => {
    bankAccountsApi.getBankAccounts()
      .then((res) => {
        const list = res.data || [];
        setBankAccounts(list);
        if (!initialInvoice?.bankDetails?.accountNumber && list.length > 0) {
          const defaultAcc = list.find((a) => a.isDefault) || list[0];
          if (defaultAcc) {
            setSelectedBankAccountId(defaultAcc.id);
            setBankName(defaultAcc.bankName);
            setAccountHolderName(defaultAcc.accountHolderName);
            setAccountNumber(defaultAcc.accountNumber);
            setIfsc(defaultAcc.ifsc);
            setBranch(defaultAcc.branch);
          }
        }
      })
      .catch(() => {});
  };

  // Fetch campaigns and bank accounts (clients are searched in PartyPicker)
  useEffect(() => {
    fetchBankAccounts();

    api.get<{ campaigns?: any[]; data?: any[] }>('/api/campaigns?limit=100')
      .then((res) => {
        setCampaigns(res.campaigns || res.data || []);
      })
      .catch(() => {});
  }, []);

  const handleSelectBankAccount = (accId: string) => {
    setSelectedBankAccountId(accId);
    const acc = bankAccounts.find((a) => a.id === accId);
    if (acc) {
      setBankName(acc.bankName);
      setAccountHolderName(acc.accountHolderName);
      setAccountNumber(acc.accountNumber);
      setIfsc(acc.ifsc);
      setBranch(acc.branch);
    }
  };

  /** Fill the invoice's customer fields from a saved party. */
  const applyParty = (party: FinanceParty) => {
    setPartyId(party._id);
    setPartyName(party.name || '');
    // Billing Address follows the party's choice (same as GST address, or its own billing address).
    // Shipping / Site Address is separate and is not filled from it.
    applyBillingFromPermanent(
      party.permanentAddress || '',
      party.billingSameAsPermanent !== false,
      party.billingSameAsPermanent === false ? party.billingAddress || '' : ''
    );
    if (party.gstNumber) setGstin(party.gstNumber);
    applyPartyTerms(party.paymentTerms);
    if (party.primaryContact?.name) setContactPerson(party.primaryContact.name);
    if (party.primaryContact?.phone) setContactMobile(party.primaryContact.phone);
    if (party.primaryContact?.email) setContactEmail(party.primaryContact.email);
    // Place of supply = the client's state; the GSTIN's first two digits are the most reliable source.
    const fromGstin = placeOfSupplyFromGstin(party.gstNumber);
    if (fromGstin) setPlaceOfSupply(fromGstin);
    else if (party.state) setPlaceOfSupply(party.state);
  };

  /** "Create party" popup submit: save the party, upload its documents, then select it. */
  const handleCreateParty = async (
    data: VendorFormData,
    extras: VendorFormExtras
  ) => {
    setCreatingParty(true);
    try {
      const { vendorType, ...rest } = toVendorPayload(data);
      const res = await partiesApi.create({ ...rest, ...extras.address, clientType: vendorType });
      const party = res.data;
      let notice = `Party "${party.name}" created and selected.`;
      if (extras.files.length) {
        try {
          await partiesApi.uploadDocuments(party._id, extras.files);
        } catch {
          notice += ' Its documents could not be uploaded — please try again later.';
        }
      }
      setPartyListVersion((v) => v + 1);
      applyParty(party);
      setPartyNotice(notice);
      return true;
    } finally {
      setCreatingParty(false);
    }
  };

  // Handle party / lead selection from the search box and auto-fill
  const handleSelectParty = (picked: PickedParty) => {
    setPartyNotice(null);
    if (picked.kind === 'party') {
      applyParty(picked.party);
      return;
    }
    const lead = picked.lead;
    setPartyId(lead.id);
    setPartyName(lead.companyName || '');
    // A lead's company address is its permanent address.
    applyBillingFromPermanent(lead.companyAddress || '', true);
    if (lead.contactPerson) setContactPerson(lead.contactPerson);
    if (lead.mobile) setContactMobile(lead.mobile);
    if (lead.email) setContactEmail(lead.email);
    if (lead.gstNumber) setGstin(lead.gstNumber);
    applyPartyTerms(lead.paymentTerms);
    // Place of supply = the client's state (GSTIN's first two digits first, then the lead's state).
    const leadPos = placeOfSupplyFromGstin(lead.gstNumber) || lead.state;
    if (leadPos) setPlaceOfSupply(leadPos);
    else if (lead.city) setPlaceOfSupply(lead.city);
  };

  // Line item handlers
  const handleItemChange = (index: number, field: keyof LineItemState, value: any) => {
    setItems((prev) => {
      const copy = [...prev];
      copy[index] = { ...copy[index], [field]: value };
      return copy;
    });
  };


  const siteRowFrom = (s: SiteInvoiceLine): LineItemState => ({
    name: s.name,
    description: s.description,
    hsn: s.hsn,
    quantity: s.quantity,
    unit: s.unit,
    discountRupees: s.discountRupees,
    rateRupees: s.rateRupees,
    taxPercent: s.taxPercent,
    taxType: s.taxType,
    site: s.site,
  });

  /** Set the rows and keep the "Manual %" tax flags in step with their (possibly shifted) positions. */
  const replaceItems = (next: LineItemState[]) => {
    const rows = next;
    const custom: Record<number, boolean> = {};
    rows.forEach((row, idx) => {
      if (!row.site && ![0, 5, 12, 18, 28].includes(Number(row.taxPercent))) custom[idx] = true;
    });
    setItems(rows);
    setCustomTaxRows(custom);
    setActiveItemIndex(rows.length - 1);
  };

  /** Rows saved from the site popup. */
  const handleSitesSaved = (siteLines: SiteInvoiceLine[]) => {
    const isBlank = (i: LineItemState) => !i.site && !i.name.trim() && !Number(i.rateRupees);

    if (siteModalMode === 'edit') {
      // Swap the old site rows for the edited list, where the first site row was.
      const firstSite = items.findIndex((i) => i.site);
      const before = items.slice(0, Math.max(0, firstSite)).filter((i) => !i.site);
      const after = items.slice(Math.max(0, firstSite)).filter((i) => !i.site);
      replaceItems([...before, ...siteLines.map(siteRowFrom), ...after]);
      setSiteNotice(
        siteLines.length
          ? `Sites updated — ${siteLines.length} site${siteLines.length === 1 ? '' : 's'} on the bill.`
          : 'All sites removed from the bill.'
      );
      return;
    }

    // Add: fill blank rows first, then append.
    replaceItems([...items.filter((i) => !isBlank(i)), ...siteLines.map(siteRowFrom)]);
    setSiteNotice(`${siteLines.length} site${siteLines.length === 1 ? '' : 's'} added to the bill.`);
  };

  const siteRowsForEdit = items.filter((i) => i.site).map((i) => i.site as SiteLine);

  /**
   * Picking a campaign fills the invoice from it: its sites become the items (replacing the
   * site rows, after a confirm if there are any) and its client is selected when no party is.
   * Everything stays editable; the user only checks what's left.
   */
  const handleCampaignChange = async (id: string) => {
    setCampaignId(id);
    if (!id) return;
    const campaign = campaigns.find((c) => (c._id || c.id) === id);
    if (!campaign) return;
    const notes: string[] = [];

    const sites = campaign.siteItems || [];
    if (sites.length) {
      const hasSiteRows = items.some((i) => i.site);
      const replace =
        !hasSiteRows ||
        window.confirm(
          `Replace the sites on this invoice with the ${sites.length} site${sites.length === 1 ? '' : 's'} of ${campaign.name}?`
        );
      if (replace) {
        const isBlank = (i: LineItemState) => !i.site && !i.name.trim() && !Number(i.rateRupees);
        const keep = items.filter((i) => !i.site && !isBlank(i));
        replaceItems([...keep, ...sites.map((site) => siteRowFrom(toInvoiceLine(site)))]);
        notes.push(`${sites.length} site${sites.length === 1 ? '' : 's'} loaded from the campaign.`);
      }
    }

    if (!partyId) {
      const lead = campaign.leadId && typeof campaign.leadId === 'object' ? campaign.leadId : null;
      const leadId = lead ? lead._id : typeof campaign.leadId === 'string' ? campaign.leadId : '';
      const clientName = (lead?.companyName || campaign.clientName || '').trim();
      if (clientName) {
        try {
          const res = await partiesApi.options(clientName);
          const { parties = [], leads = [] } = res.data || {};
          const sameName = (n?: string) => (n || '').trim().toLowerCase() === clientName.toLowerCase();
          const party = parties.find((pt) => sameName(pt.name));
          const matchLead = leads.find((l) => l.id === leadId) || leads.find((l) => sameName(l.companyName));
          if (party) handleSelectParty({ kind: 'party', party });
          else if (matchLead) handleSelectParty({ kind: 'lead', lead: matchLead });
          if (party || matchLead) notes.push(`Client "${clientName}" selected.`);
          else notes.push(`Client "${clientName}" not found as a party — please select it.`);
        } catch {
          notes.push('Could not load the campaign client — please select it.');
        }
      }
    }

    if (notes.length) setSiteNotice(`${notes.join(' ')} Please check the remaining details.`);
  };

  const handleRemoveItem = (index: number) => {
    setItems((prev) => prev.filter((_, i) => i !== index));
    setCustomTaxRows((prev) => {
      const next: Record<number, boolean> = {};
      Object.entries(prev).forEach(([key, val]) => {
        const k = Number(key);
        if (k < index) {
          next[k] = val;
        } else if (k > index) {
          next[k - 1] = val;
        }
      });
      return next;
    });
    if (activeItemIndex === index) {
      setActiveItemIndex(Math.max(0, index - 1));
    }
  };

  // Real-time calculation of invoice totals
  const calculations = useMemo(() => {
    let subtotalRupees = 0;
    let totalItemDiscountRupees = 0;
    let taxAmountRupees = 0;
    let rateAdjustRupees = 0;

    const lineCalculations = items.map((item) => {
      const qty = Number(item.quantity) || 0;
      const rate = Number(item.rateRupees) || 0;
      const disc = Math.max(0, Number(item.discountRupees) || 0);
      const taxPct = item.taxPercent === '' ? 0 : Math.max(0, Math.min(100, Number(item.taxPercent) || 0));

      const base = qty * rate;
      const taxable = Math.max(0, base - disc);
      const tax = (taxable * taxPct) / 100;
      const total = taxable + tax;

      // The Rate column shows 2 decimals (₹1,111.11) but the line keeps the exact price
      // (₹10,000 ÷ 9). The paise gap between Qty × shown rate and the line's base is
      // shown openly as "rate rounding", never hidden.
      const rateAdjust = rateRoundingPaise(qty, rate * 100) / 100;

      subtotalRupees += base;
      totalItemDiscountRupees += disc;
      taxAmountRupees += tax;
      rateAdjustRupees += rateAdjust;

      return {
        base,
        discount: disc,
        taxable,
        tax,
        total,
        rateAdjust,
      };
    });
    rateAdjustRupees = Math.round(rateAdjustRupees * 100) / 100;

    // CGST / SGST / IGST rows for the summary, grouped by rate.
    const taxRows = taxBreakdown(
      items.map((item, i) => ({
        rate: item.taxPercent === '' ? 0 : Number(item.taxPercent) || 0,
        type: item.taxType ?? 'GST',
        tax: lineCalculations[i].tax,
      }))
    );

    const overallDisc = Number(discountRupees) || 0;
    const charges = Number(additionalChargesRupees) || 0;
    const taxableRupees = Math.max(0, subtotalRupees - totalItemDiscountRupees - overallDisc + charges);
    const tcs = Number(tcsRupees) || 0;

    // The total before round-off, in whole paise, worked out exactly as the backend
    // saves it (calculateInvoiceTotals in invoice.service.ts), so the auto round-off
    // shown here is the one that gets stored.
    const paise = (r: unknown) => Math.round((Number(r) || 0) * 100);
    let subtotalP = 0;
    let itemDiscP = 0;
    let taxP = 0;
    for (const item of items) {
      const qty = Math.max(0.001, Number(item.quantity) || 1);
      const rateP = Math.max(0, Math.round((Number(item.rateRupees) || 0) * 100 * 10000) / 10000);
      const baseP = Math.round(qty * rateP);
      const discP = Math.max(0, paise(item.discountRupees));
      const pct = item.taxPercent === '' ? 0 : Math.max(0, Math.min(100, Number(item.taxPercent) || 0));
      subtotalP += baseP;
      itemDiscP += discP;
      taxP += Math.round((Math.max(0, baseP - discP) * pct) / 100);
    }
    const preRoundPaise =
      Math.max(0, subtotalP - itemDiscP - Math.max(0, paise(overallDisc)) + Math.max(0, paise(charges))) +
      taxP +
      Math.max(0, paise(tcs));
    const autoRoundOffPaise = Math.round(preRoundPaise / 100) * 100 - preRoundPaise;

    const roundOff = autoRoundOff ? autoRoundOffPaise / 100 : Number(roundOffRupees) || 0;
    const grandTotalRupees = autoRoundOff
      ? Math.max(0, (preRoundPaise + autoRoundOffPaise) / 100)
      : Math.max(0, taxableRupees + taxAmountRupees + tcs + roundOff);

    return {
      lineCalculations,
      subtotalRupees,
      rateAdjustRupees,
      totalItemDiscountRupees,
      taxableRupees,
      taxAmountRupees,
      taxRows,
      roundOffRupees: roundOff,
      grandTotalRupees,
    };
  }, [items, discountRupees, additionalChargesRupees, tcsRupees, roundOffRupees, autoRoundOff]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!partyName.trim()) {
      setError('Please provide a Party / Customer Name.');
      return;
    }

    if (items.length === 0) {
      setError('No site is selected yet — use "Add Item" to add at least one site to the invoice.');
      return;
    }

    if (items.some((i) => !i.name.trim())) {
      setError('All line items must have a valid item name.');
      return;
    }

    if (isQuote) {
      if (!partyId) {
        setError('Select the client (saved party or lead) this quotation is for.');
        return;
      }
      if (Number(discountRupees) || Number(additionalChargesRupees) || Number(tcsRupees)) {
        setError('Bill-level discount, additional charges and TCS are not used on a quotation. Use the line discount instead.');
        return;
      }
    }

    setSaving(true);
    setError(null);

    try {
      if (isQuote) {
        await quotationsApi.create({
          partyId: partyId!,
          clientName: partyName.trim(),
          clientContactPerson: contactPerson || undefined,
          clientEmail: contactEmail || undefined,
          clientPhone: contactMobile || undefined,
          clientGstin: gstin || undefined,
          clientAddress: billingAddress || undefined,
          clientState: placeOfSupply || undefined,
          isInterState: items.some((i) => i.taxType === 'IGST'),
          notes: notes || undefined,
          terms: termsAndConditions
            .split('\n')
            .map((t) => t.trim())
            .filter(Boolean),
          bankDetails: { bankName, accountNumber, ifscCode: ifsc, branch, accountName: accountHolderName },
          validUntil: new Date(dueDate).toISOString(),
          sites: items.map((i) => {
            const qty = Number(i.quantity) || 1;
            const s = i.site;
            if (s) {
              const h = s.sizeHeight.trim();
              const l = s.sizeLength.trim();
              return {
                description: s.description.trim(),
                siteDescription: s.siteDescription?.trim() || undefined,
                size: h || l ? `${h || '?'} x ${l || '?'} ft` : undefined,
                rate: Number(s.rate) || 0,
                days: Number(s.days) || undefined,
                startDate: s.hasCustomDates && s.startDate ? s.startDate : undefined,
                endDate: s.hasCustomDates && s.endDate ? s.endDate : undefined,
                discountPercent: s.discountPercent || 0,
                taxPercent: s.taxPercent ?? 18,
              };
            }
            const gross = (Number(i.rateRupees) || 0) * qty;
            const disc = Number(i.discountRupees) || 0;
            return {
              description: i.name.trim(),
              siteDescription: i.description.trim() || undefined,
              rate: gross,
              discountPercent: gross > 0 ? Math.min(100, Math.round((disc / gross) * 10000) / 100) : 0,
              taxPercent: i.taxPercent === '' ? 0 : Math.max(0, Math.min(100, Number(i.taxPercent) || 0)),
            };
          }),
        });
        router.push('/finance/invoices?tab=quotations');
        return;
      }
      const payload = {
        type,
        invoicePrefix,
        invoiceNumber: invoiceNumber.trim() || undefined,
        partyId: partyId || undefined,
        partyName: partyName.trim(),
        billingAddress,
        shippingAddress,
        gstin,
        placeOfSupply,
        contactPerson,
        contactMobile,
        contactEmail,
        campaignId: campaignId || undefined,
        invoiceDate: new Date(invoiceDate).toISOString(),
        dueDate: new Date(dueDate).toISOString(),
        items: items.map((i) => ({
          name: i.name.trim(),
          description: i.description.trim(),
          hsn: i.hsn.trim(),
          quantity: Number(i.quantity) || 1,
          unit: i.unit.trim() || 'Nos',
          discount: Math.round((Number(i.discountRupees) || 0) * 100), // convert to paise
          // Paise, kept to 1/10000 paisa so a site's full price split over its Qty adds back up exactly.
          rate: Math.round((Number(i.rateRupees) || 0) * 100 * 10000) / 10000,
          taxPercent: i.taxPercent === '' ? 0 : Math.max(0, Math.min(100, Number(i.taxPercent) || 0)),
          taxType: i.taxType ?? 'GST',
        })),
        discount: Math.round((Number(discountRupees) || 0) * 100),
        additionalCharges: Math.round((Number(additionalChargesRupees) || 0) * 100),
        tcs: Math.round((Number(tcsRupees) || 0) * 100),
        roundOff: Math.round(calculations.roundOffRupees * 100),
        bankDetails: {
          bankName,
          accountNumber,
          ifsc,
          branch,
          accountHolderName,
        },
        termsAndConditions,
        notes,
        status,
        editNote: isEdit ? editNote || 'Updated via Invoice Editor' : undefined,
      };

      if (isEdit && initialInvoice) {
        const res = await invoicesApi.updateInvoice(initialInvoice.id || (initialInvoice as any)._id, payload);
        const targetType = res.invoice?.type || type;
        router.push(targetType === 'proforma' ? `/finance/proforma-invoices/${res.invoice.id}` : `/finance/invoices/${res.invoice.id}`);
      } else {
        const res = await invoicesApi.createInvoice(payload);
        const targetType = res.invoice?.type || type;
        router.push(targetType === 'proforma' ? `/finance/proforma-invoices/${res.invoice.id}` : `/finance/invoices/${res.invoice.id}`);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to save invoice. Please check all fields.');
    } finally {
      setSaving(false);
    }
  };

  // View-only users (Operations Executive), and proforma-only users on a Sales Invoice,
  // can't use this form; the API would refuse the save anyway.
  const formBlocked = isQuote
    ? !hasPermission('quotations.create')
    : !canCreateParty || (proformaOnly && (initialInvoice?.type ?? type) !== 'proforma');
  if (formBlocked) {
    return (
      <div className="mx-auto max-w-lg rounded-xl border border-amber-200 bg-amber-50 p-6 text-center text-sm text-amber-900">
        <p className="font-semibold">Read-Only Access</p>
        <p className="mt-1 text-xs">
          {canCreateParty
            ? 'You can create and edit Proforma Invoices only. Sales Invoices are managed by Finance.'
            : 'You can view invoices, but not create or edit them.'}
        </p>
        <button
          type="button"
          onClick={() => router.push('/finance/invoices')}
          className="mt-3 text-xs font-semibold text-[#6E1D1D] hover:underline"
        >
          Back to Invoices
        </button>
      </div>
    );
  }

  return (
    <>
      <form onSubmit={handleSubmit} className="space-y-6 max-w-6xl mx-auto pb-16">
      {/* Header bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => router.back()}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              {isQuote ? 'Create Quotation' : isEdit ? `Edit ${type === 'proforma' ? 'Proforma' : 'Sales'} Invoice` : `Create ${type === 'proforma' ? 'Proforma' : 'Sales'} Invoice`}
            </h1>
            <p className="text-xs text-slate-500">
              {isQuote ? 'Quotation for the client, with sites, rates and GST' : type === 'proforma' ? 'Draft quotation / proforma billing document' : 'Tax-compliant sales invoice & GST billing'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Type Toggle (not for proforma-only users) */}
          {!isEdit && !proformaOnly && !isQuote && (
            <div className="flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setType('sales_invoice');
                  setInvoicePrefix('INV');
                }}
                className={`px-3 py-1.5 rounded-md transition-all ${
                  type === 'sales_invoice' ? 'bg-white text-[#6E1D1D] shadow-2xs font-bold' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Sales Invoice
              </button>
              <button
                type="button"
                onClick={() => {
                  setType('proforma');
                  setInvoicePrefix('PI');
                }}
                className={`px-3 py-1.5 rounded-md transition-all ${
                  type === 'proforma' ? 'bg-white text-[#6E1D1D] shadow-2xs font-bold' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Proforma Invoice
              </button>
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-[#6E1D1D] px-5 py-2 text-xs font-semibold text-white shadow hover:bg-[#581717] focus:ring-2 focus:ring-[#6E1D1D]/50 transition-all disabled:opacity-50"
          >
            <CheckCircle className="h-4 w-4" />
            {saving ? 'Saving...' : isEdit ? 'Save Changes' : isQuote ? 'Save Quotation' : 'Save Invoice'}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3.5 text-xs text-red-700 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {/* Top Grid: Party Details & Invoice Metadata */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Customer / Party Section (2 Cols) */}
        <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Building2 className="h-4 w-4 text-[#6E1D1D]" />
              Customer / Party Information
            </h2>
            <span className="text-[11px] text-slate-400">Auto-populates from CRM Leads</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Existing Party Select */}
            <div className="sm:col-span-2">
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Select Existing Client / Lead
                </label>
                {canCreateParty && (
                  <button
                    type="button"
                    onClick={() => setPartyModalOpen(true)}
                    className="inline-flex items-center gap-1 rounded-md border border-[#6E1D1D]/30 px-2 py-0.5 text-[11px] font-semibold text-[#6E1D1D] hover:bg-[#6E1D1D]/5"
                  >
                    <Plus className="h-3 w-3" />
                    Create party
                  </button>
                )}
              </div>
              <PartyPicker
                selectedLabel={partyId ? partyName || 'Selected client' : null}
                refreshKey={partyListVersion}
                onPick={handleSelectParty}
                onClear={() => {
                  setPartyId(null);
                  setPartyNotice(null);
                  // No client = no permanent address; keep what's typed but make it editable.
                  setPermanentAddress('');
                  setBillingSameAsPermanent(false);
                  // No party = no payment terms: back to the default due date (unless typed).
                  setPartyTerms(null);
                }}
              />
              <p className="mt-1 text-[11px] text-slate-400">
                Pick a saved party or CRM lead, or leave empty and type the details below.
              </p>
              {partyNotice && (
                <p className="mt-1 flex items-center gap-1 text-[11px] text-emerald-700">
                  <CheckCircle className="h-3 w-3" />
                  {partyNotice}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Party / Company Name <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                value={partyName}
                onChange={(e) => setPartyName(e.target.value)}
                placeholder="e.g. Acme Retail Ltd"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#6E1D1D] focus:ring-1 focus:ring-[#6E1D1D] outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Customer GSTIN</label>
              <input
                type="text"
                value={gstin}
                onChange={(e) => setGstin(e.target.value.toUpperCase())}
                placeholder="27AABCU9603R1ZM"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#6E1D1D] focus:ring-1 focus:ring-[#6E1D1D] outline-none"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-slate-700">Billing Address</label>
                <label
                  className={`inline-flex items-center gap-1.5 text-[11px] ${
                    permanentAddress.trim() ? 'cursor-pointer text-slate-600' : 'cursor-not-allowed text-slate-400'
                  }`}
                  title={permanentAddress.trim() ? undefined : 'Select a party that has a permanent address first'}
                >
                  <input
                    type="checkbox"
                    checked={billingSameAsPermanent}
                    disabled={!permanentAddress.trim()}
                    onChange={(e) => {
                      const same = e.target.checked;
                      setBillingSameAsPermanent(same);
                      // Unticked: start a new address (keep it only if it was already different).
                      setBillingAddress(same ? permanentAddress : billingAddress === permanentAddress ? '' : billingAddress);
                    }}
                    className="h-3.5 w-3.5 accent-[#6E1D1D]"
                  />
                  Same as permanent address
                </label>
              </div>
              <textarea
                rows={2}
                value={billingAddress}
                readOnly={billingSameAsPermanent}
                onChange={(e) => setBillingAddress(e.target.value)}
                placeholder={billingSameAsPermanent ? '' : 'Enter the billing address...'}
                className={`w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#6E1D1D] focus:ring-1 focus:ring-[#6E1D1D] outline-none ${
                  billingSameAsPermanent ? 'bg-slate-50 text-slate-600' : ''
                }`}
              />
              <p className="mt-0.5 text-[10px] text-slate-400">
                {billingSameAsPermanent
                  ? "Using the client's permanent (GST) address — untick to enter a different one."
                  : permanentAddress.trim()
                    ? 'Enter a new billing address, or tick "Same as permanent address".'
                    : 'Type the billing address.'}
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Shipping / Site Address</label>
              <textarea
                rows={2}
                value={shippingAddress}
                onChange={(e) => setShippingAddress(e.target.value)}
                placeholder="Where the media is displayed / delivered (separate from billing)..."
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#6E1D1D] focus:ring-1 focus:ring-[#6E1D1D] outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Place of Supply</label>
              <input
                type="text"
                value={placeOfSupply}
                onChange={(e) => setPlaceOfSupply(e.target.value)}
                placeholder="Madhya Pradesh (23)"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#6E1D1D] focus:ring-1 focus:ring-[#6E1D1D] outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Contact Person & Phone</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={contactPerson}
                  onChange={(e) => setContactPerson(e.target.value)}
                  placeholder="Person name"
                  className="w-1/2 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#6E1D1D] focus:ring-1 focus:ring-[#6E1D1D] outline-none"
                />
                <input
                  type="text"
                  value={contactMobile}
                  onChange={(e) => setContactMobile(e.target.value)}
                  placeholder="Mobile"
                  className="w-1/2 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#6E1D1D] focus:ring-1 focus:ring-[#6E1D1D] outline-none"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Invoice Metadata (1 Col) */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <FileText className="h-4 w-4 text-[#6E1D1D]" />
              {isQuote ? 'Quotation Details' : 'Invoice Details'}
            </h2>
            <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-[#F8E6E6] text-[#6E1D1D]">
              {isQuote ? 'Quotation' : type === 'proforma' ? 'Proforma' : 'Tax Invoice'}
            </span>
          </div>

          <div className="space-y-3">
            {isQuote ? (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Quotation Number</label>
                <input
                  type="text"
                  readOnly
                  value=""
                  placeholder="[Auto Generated]"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 outline-none bg-slate-50 font-mono"
                />
              </div>
            ) : (
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Prefix</label>
                <input
                  type="text"
                  value={invoicePrefix}
                  onChange={(e) => setInvoicePrefix(e.target.value.toUpperCase())}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#6E1D1D] outline-none text-center font-semibold"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Invoice Number</label>
                <input
                  type="text"
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  placeholder="[Auto Generated]"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#6E1D1D] outline-none bg-slate-50 font-mono"
                />
              </div>
            </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{isQuote ? 'Quotation Date' : 'Invoice Date'}</label>
              <input
                type="date"
                required
                value={invoiceDate}
                onChange={(e) => setInvoiceDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#6E1D1D] outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{isQuote ? 'Valid Until' : 'Due Date'}</label>
              <input
                type="date"
                required
                value={dueDate}
                onChange={(e) => setDueDateTyped(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#6E1D1D] outline-none"
              />
              <p className="mt-1 text-[11px] text-slate-400">
                {dueDateTyped !== null ? (
                  <>
                    Set by hand.{' '}
                    {autoDueDate && dueDateTyped !== autoDueDate && (
                      <button
                        type="button"
                        onClick={() => setDueDateTyped(null)}
                        className="font-semibold text-[#6E1D1D] hover:underline"
                      >
                        Use {partyTerms?.days != null ? partyTerms.text : `${defaultDueDays} days`} ({formatDate(autoDueDate)})
                      </button>
                    )}
                  </>
                ) : partyTerms?.days != null ? (
                  <>
                    Payment terms <strong className="text-slate-600">{partyTerms.text}</strong>: {dueDays} days after the invoice date.
                  </>
                ) : partyTerms ? (
                  <>
                    Payment terms &ldquo;{partyTerms.text}&rdquo; have no day count, so {defaultDueDays} days after the invoice date.
                  </>
                ) : (
                  <>{defaultDueDays} days after the invoice date. Pick a party to use its payment terms.</>
                )}
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Link to Campaign (Optional)</label>
              <select
                value={campaignId}
                onChange={(e) => handleCampaignChange(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#6E1D1D] outline-none"
              >
                <option value="">-- No Campaign Linked --</option>
                {campaigns.map((c) => (
                  <option key={c._id || c.id} value={c._id || c.id}>
                    {c.campaignCode ? `[${c.campaignCode}] ` : ''}
                    {c.name}
                    {c.siteItems?.length ? ` · ${c.siteItems.length} site${c.siteItems.length === 1 ? '' : 's'}` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as InvoiceStatus)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#6E1D1D] outline-none"
              >
                <option value="Draft">Draft</option>
                <option value="Sent">Sent / Issued</option>
                <option value="Partially Paid">Partially Paid</option>
                <option value="Paid">Paid</option>
                <option value="Overdue">Overdue</option>
                <option value="Cancelled">Cancelled</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Items Section */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Calculator className="h-4 w-4 text-[#6E1D1D]" />
              Items & Bill of Services
            </h2>
            <p className="text-[11px] text-slate-500">
              Use <strong className="font-semibold text-slate-600">Add Item</strong> to add media sites (duration, rate,
              discount, GST — like a quotation); use <strong className="font-semibold text-slate-600">Edit</strong> on a
              row to change, delete or add more
            </p>
          </div>

          {/* Quick add: media site popup + OOH presets */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-400 font-medium hidden sm:inline">Quick Add:</span>
            <button
              type="button"
              onClick={() => setSiteModalMode('add')}
              className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2.5 py-1 text-xs font-bold text-[#6E1D1D] transition hover:bg-rose-100"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Item
            </button>
          </div>
        </div>

        {siteNotice && (
          <p className="flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-2 text-[11px] font-medium text-emerald-800">
            <CheckCircle className="h-3.5 w-3.5" />
            {siteNotice}
            <button
              type="button"
              onClick={() => setSiteNotice(null)}
              className="ml-auto text-emerald-700/70 hover:text-emerald-900"
              aria-label="Dismiss"
            >
              ✕
            </button>
          </p>
        )}

        {/* Line Items Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-600 font-semibold">
                <th className="py-2.5 px-3 w-10 text-center">#</th>
                <th className="py-2.5 px-3 min-w-[200px]">Item & Description</th>
                <th className="py-2.5 px-3 w-24">
                  HSN/SAC <span className="font-normal text-slate-400">(optional)</span>
                </th>
                <th className="py-2.5 px-3 w-20">Qty</th>
                <th className="py-2.5 px-3 w-28 text-right">Discount (₹)</th>
                <th className="py-2.5 px-3 w-28 text-right">Rate (₹)</th>
                <th className="py-2.5 px-3 min-w-[140px] text-right">Tax (%)</th>
                <th className="py-2.5 px-3 w-28 text-right">Tax (₹)</th>
                <th className="py-2.5 px-3 w-32 text-right">Amount (₹)</th>
                <th className="py-2.5 px-2 w-10 text-center"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-3 py-10 text-center">
                    <p className="text-sm font-semibold text-slate-500">No site is selected yet</p>
                    <p className="mt-1 text-[11px] text-slate-400">
                      Click{' '}
                      <button
                        type="button"
                        onClick={() => setSiteModalMode('add')}
                        className="font-semibold text-[#6E1D1D] underline-offset-2 hover:underline"
                      >
                        Add Item
                      </button>{' '}
                      to add a media site to this invoice.
                    </p>
                  </td>
                </tr>
              )}
              {items.map((item, idx) => {
                const calc = calculations.lineCalculations[idx] || { base: 0, discount: 0, taxable: 0, tax: 0, total: 0 };
                const money = (n: number) =>
                  `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

                // Site rows are read-only here — they change only through the site popup (Edit).
                if (item.site) {
                  return (
                    <tr key={idx} className="bg-rose-50/20">
                      <td className="py-3 px-3 text-center text-slate-400 font-semibold">{idx + 1}</td>
                      <td className="py-3 px-3">
                        <span className="mb-1 inline-flex items-center rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-[#6E1D1D]">
                          Media Site
                        </span>
                        <p className="font-semibold text-slate-900">{item.name}</p>
                        {item.description && <p className="whitespace-pre-line text-[11px] text-slate-500">{item.description}</p>}
                      </td>
                      <td className="py-3 px-3 text-center text-slate-600">{item.hsn || '-'}</td>
                      <td className="py-3 px-3 text-center font-medium text-slate-900">{item.quantity}</td>
                      <td className="py-3 px-3 text-right text-slate-700">
                        {Number(item.discountRupees) > 0 ? money(Number(item.discountRupees)) : '-'}
                      </td>
                      <td className="py-3 px-3 text-right font-medium text-slate-900">{money(Number(item.rateRupees) || 0)}</td>
                      <td className="py-3 px-3 text-right">
                        <p className="font-semibold text-slate-700">
                          {taxLabel(Number(item.taxPercent) || 0, item.taxType ?? 'GST')}
                        </p>
                        <p className="text-[10px] text-slate-400">
                          {taxSplitText(Number(item.taxPercent) || 0, item.taxType ?? 'GST')}
                        </p>
                      </td>
                      <td className="py-3 px-3 text-right text-slate-600 font-medium">{money(calc.tax)}</td>
                      <td className="py-3 px-3 text-right font-bold text-slate-900">
                        {money(calc.total)}
                        {calc.rateAdjust !== 0 && (
                          <p
                            className="text-[10px] font-medium text-amber-700"
                            title="Qty × the rate shown differs from the exact price entered by this amount"
                          >
                            incl. {calc.rateAdjust > 0 ? '+' : '-'}₹{Math.abs(calc.rateAdjust).toFixed(2)} rate rounding
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-2 text-center">
                        <button
                          type="button"
                          onClick={() => setSiteModalMode('edit')}
                          className="inline-flex items-center gap-1 rounded-md border border-[#6E1D1D]/30 px-2 py-1 text-[11px] font-semibold text-[#6E1D1D] transition hover:bg-[#6E1D1D]/5"
                          title="Edit, delete or add sites"
                        >
                          <Pencil className="h-3 w-3" />
                          Edit
                        </button>
                      </td>
                    </tr>
                  );
                }

                return (
                  <tr
                    key={idx}
                    onClick={() => setActiveItemIndex(idx)}
                    className={`transition-colors ${activeItemIndex === idx ? 'bg-amber-50/20' : 'hover:bg-slate-50/50'}`}
                  >
                    <td className="py-3 px-3 text-center text-slate-400 font-semibold">{idx + 1}</td>
                    <td className="py-3 px-3 space-y-1">
                      <input
                        type="text"
                        required
                        value={item.name}
                        onChange={(e) => handleItemChange(idx, 'name', e.target.value)}
                        placeholder="e.g. Bandra Billboard Hoarding"
                        className="w-full rounded border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 font-medium focus:border-[#6E1D1D] outline-none"
                      />
                      <input
                        type="text"
                        value={item.description}
                        onChange={(e) => handleItemChange(idx, 'description', e.target.value)}
                        placeholder="Size, location, specific details..."
                        className="w-full rounded border border-slate-100 bg-slate-50/50 px-2 py-1 text-[11px] text-slate-600 focus:border-[#6E1D1D] outline-none"
                      />
                    </td>
                    <td className="py-3 px-3">
                      <input
                        type="text"
                        value={item.hsn}
                        onChange={(e) => handleItemChange(idx, 'hsn', e.target.value)}
                        placeholder="Optional"
                        className="w-full rounded border border-slate-200 px-2 py-1.5 text-xs text-slate-800 text-center placeholder:text-slate-300 focus:border-[#6E1D1D] outline-none"
                      />
                    </td>
                    <td className="py-3 px-3">
                      <input
                        type="number"
                        min="0.01"
                        step="any"
                        required
                        value={item.quantity}
                        onChange={(e) => handleItemChange(idx, 'quantity', parseFloat(e.target.value) || 0)}
                        className="w-full rounded border border-slate-200 px-2 py-1.5 text-xs text-slate-900 text-center font-medium focus:border-[#6E1D1D] outline-none"
                      />
                    </td>
                    <td className="py-3 px-3 text-right">
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={item.discountRupees !== undefined && Number(item.discountRupees) > 0 ? item.discountRupees : ''}
                        onChange={(e) => {
                          const val = parseFloat(e.target.value);
                          handleItemChange(idx, 'discountRupees', isNaN(val) ? 0 : Math.max(0, val));
                        }}
                        placeholder="0.00"
                        className="w-full rounded border border-slate-200 px-2 py-1.5 text-xs text-slate-900 text-right font-medium focus:border-[#6E1D1D] outline-none"
                      />
                    </td>
                    <td className="py-3 px-3 text-right">
                      <input
                        type="number"
                        min="0"
                        step="any"
                        required
                        value={item.rateRupees || ''}
                        onChange={(e) => handleItemChange(idx, 'rateRupees', parseFloat(e.target.value) || 0)}
                        placeholder="0.00"
                        className="w-full rounded border border-slate-200 px-2 py-1.5 text-xs text-slate-900 text-right font-medium focus:border-[#6E1D1D] outline-none"
                      />
                    </td>
                    {/* TAX with Manual option */}
                    <td className="py-3 px-3 text-right">
                      <div className="flex items-center justify-end">
                        {customTaxRows[idx] ? (
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              min="0"
                              max="100"
                              step="any"
                              value={item.taxPercent}
                              onChange={(e) => {
                                const val = e.target.value;
                                if (val === '') {
                                  handleItemChange(idx, 'taxPercent', '');
                                } else {
                                  const num = parseFloat(val);
                                  handleItemChange(
                                    idx,
                                    'taxPercent',
                                    isNaN(num) ? 0 : Math.max(0, Math.min(100, num))
                                  );
                                }
                              }}
                              onFocus={(e) => e.target.select()}
                              placeholder="%"
                              className="w-16 rounded-lg border border-[#6E1D1D] px-1.5 py-1 text-xs font-bold text-slate-900 text-right outline-none"
                            />
                            <span className="text-xs font-bold text-slate-500">%</span>
                            <button
                              type="button"
                              title="Switch back to presets"
                              onClick={() => {
                                setCustomTaxRows((prev) => ({ ...prev, [idx]: false }));
                                if (![0, 5, 12, 18, 28].includes(Number(item.taxPercent))) {
                                  handleItemChange(idx, 'taxPercent', 18);
                                }
                              }}
                              className="text-[11px] text-slate-400 hover:text-slate-700 px-1"
                            >
                              ✕
                            </button>
                          </div>
                        ) : (
                          <select
                            value={
                              [0, 5, 12, 18, 28].includes(Number(item.taxPercent))
                                ? Number(item.taxPercent)
                                : 'manual'
                            }
                            onChange={(e) => {
                              if (e.target.value === 'manual') {
                                setCustomTaxRows((prev) => ({ ...prev, [idx]: true }));
                              } else {
                                handleItemChange(idx, 'taxPercent', Number(e.target.value));
                              }
                            }}
                            className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:border-[#6E1D1D]"
                          >
                            <option value="0">0%</option>
                            <option value="5">5%</option>
                            <option value="12">12%</option>
                            <option value="18">18%</option>
                            <option value="28">28%</option>
                            <option value="manual">Manual %</option>
                          </select>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right text-slate-600 font-medium">
                      ₹{calc.tax.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className="py-3 px-3 text-right font-bold text-slate-900">
                      ₹{calc.total.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className="py-3 px-2 text-center">
                      <button
                        type="button"
                        onClick={() => handleRemoveItem(idx)}
                        className="text-slate-300 hover:text-red-600 transition-colors"
                        title="Remove Item"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Item count (items are added with "Add Item" at the top) */}
        <div className="pt-2 flex items-center justify-end border-t border-slate-100">
          <span className="text-[11px] text-slate-400">
            {items.length} item{items.length === 1 ? '' : 's'} in this invoice
          </span>
        </div>

        {/* Recent Sales Prices Widget for active item */}
        {activeItemIndex !== null && items[activeItemIndex]?.name && partyId && (
          <RecentPricesWidget
            partyId={partyId}
            itemName={items[activeItemIndex].name}
            onSelectRate={(ratePaise) => {
              handleItemChange(activeItemIndex, 'rateRupees', ratePaise / 100);
            }}
          />
        )}
      </div>

      {/* Bottom Section: Bank Details, Terms & Calculations Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Bank & Terms (Left) */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-[#6E1D1D]" />
              <h3 className="text-sm font-bold text-slate-900">Bank Details & Terms</h3>
            </div>
            <button
              type="button"
              onClick={() => setBankModalOpen(true)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#6E1D1D] hover:underline"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Bank Account
            </button>
          </div>

          {/* Quick Bank Account Selector */}
          {bankAccounts.length > 0 && (
            <div>
              <label className="block text-slate-600 font-medium text-xs mb-1">Select Saved Bank Account</label>
              <select
                value={selectedBankAccountId}
                onChange={(e) => handleSelectBankAccount(e.target.value)}
                className="w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-[#6E1D1D]"
              >
                <option value="">-- Custom / Manual Bank Entry --</option>
                {bankAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.bankName} - {acc.accountNumber} ({acc.branch}){acc.isDefault ? ' [DEFAULT]' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-slate-600 font-medium mb-1">Bank Name</label>
              <input
                type="text"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                className="w-full rounded border border-slate-200 px-2.5 py-1.5 outline-none focus:border-[#6E1D1D]"
              />
            </div>
            <div>
              <label className="block text-slate-600 font-medium mb-1">A/C Number</label>
              <input
                type="text"
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                className="w-full rounded border border-slate-200 px-2.5 py-1.5 outline-none focus:border-[#6E1D1D] font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-600 font-medium mb-1">IFSC Code</label>
              <input
                type="text"
                value={ifsc}
                onChange={(e) => setIfsc(e.target.value.toUpperCase())}
                className="w-full rounded border border-slate-200 px-2.5 py-1.5 outline-none focus:border-[#6E1D1D] font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-600 font-medium mb-1">Branch</label>
              <input
                type="text"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                className="w-full rounded border border-slate-200 px-2.5 py-1.5 outline-none focus:border-[#6E1D1D]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Terms & Conditions</label>
            <textarea
              rows={2}
              value={termsAndConditions}
              onChange={(e) => setTermsAndConditions(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#6E1D1D] outline-none"
            />
          </div>

          {isEdit && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Edit Reason / Note (Audit Log)</label>
              <input
                type="text"
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                placeholder="Reason for modifying this invoice..."
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#6E1D1D] outline-none"
              />
            </div>
          )}
        </div>

        {/* Summary & Totals Box (Right) */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-5 shadow-2xs space-y-3">
          <h3 className="text-sm font-bold text-slate-900 border-b border-slate-200 pb-2">
            Invoice Summary & Calculations
          </h3>

          <div className="space-y-2 text-xs">
            {/* Qty × the 2-decimal rate shown, then the paise that makes it the exact price typed */}
            {calculations.rateAdjustRupees !== 0 && (
              <>
                <div className="flex justify-between text-slate-500">
                  <span>Qty × Rate (as shown):</span>
                  <span className="font-medium text-slate-700">
                    ₹{(calculations.subtotalRupees - calculations.rateAdjustRupees).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
                <div
                  className="flex justify-between text-amber-700"
                  title="The Rate column is rounded to 2 decimals; this is the difference to the exact price entered for the site(s)."
                >
                  <span>Rate Rounding Adjustment ({calculations.rateAdjustRupees > 0 ? '+' : '-'}):</span>
                  <span className="font-semibold">
                    {calculations.rateAdjustRupees > 0 ? '+' : '-'}₹{Math.abs(calculations.rateAdjustRupees).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
              </>
            )}
            <div className="flex justify-between text-slate-600">
              <span>Subtotal (Base Total):</span>
              <span className="font-semibold text-slate-900">
                ₹{calculations.subtotalRupees.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>

            {calculations.totalItemDiscountRupees > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Item Discounts (-):</span>
                <span className="font-semibold">
                  -₹{calculations.totalItemDiscountRupees.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
            )}

            <div className="flex items-center justify-between gap-3 text-slate-600">
              <span>Discount (-):</span>
              <div className="flex items-center gap-1 w-32">
                <span className="text-slate-400">₹</span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={discountRupees || ''}
                  onChange={(e) => setDiscountRupees(parseFloat(e.target.value) || 0)}
                  placeholder="0.00"
                  className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-right text-xs focus:border-[#6E1D1D] outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 text-slate-600">
              <span>Additional Charges (+):</span>
              <div className="flex items-center gap-1 w-32">
                <span className="text-slate-400">₹</span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={additionalChargesRupees || ''}
                  onChange={(e) => setAdditionalChargesRupees(parseFloat(e.target.value) || 0)}
                  placeholder="0.00"
                  className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-right text-xs focus:border-[#6E1D1D] outline-none"
                />
              </div>
            </div>

            <div className="flex justify-between border-t border-slate-200 pt-2 text-slate-700 font-medium">
              <span>Taxable Value:</span>
              <span>
                ₹{calculations.taxableRupees.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>

            {/* GST split half CGST + half SGST; IGST shown whole — grouped by rate */}
            {calculations.taxRows.map((row) => (
              <div key={row.label} className="flex justify-between text-slate-500">
                <span className="pl-2">{row.label}:</span>
                <span className="font-medium text-slate-700">
                  ₹{row.amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
            ))}

            <div className="flex justify-between text-slate-600">
              <span>Total Tax (+):</span>
              <span className="font-semibold text-slate-900">
                ₹{calculations.taxAmountRupees.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3 text-slate-600">
              <span>TCS (+):</span>
              <div className="flex items-center gap-1 w-32">
                <span className="text-slate-400">₹</span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={tcsRupees || ''}
                  onChange={(e) => setTcsRupees(parseFloat(e.target.value) || 0)}
                  placeholder="0.00"
                  className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-right text-xs focus:border-[#6E1D1D] outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 text-slate-600">
              <span className="flex items-center gap-2">
                Round Off:
                <label
                  className="inline-flex cursor-pointer select-none items-center gap-1 text-[11px] text-slate-500"
                  title="Round the Total Invoice Amount to the nearest rupee automatically"
                >
                  <input
                    type="checkbox"
                    checked={autoRoundOff}
                    onChange={(e) => {
                      // Switching to manual starts from the current auto value.
                      if (!e.target.checked) setRoundOffRupees(calculations.roundOffRupees);
                      setAutoRoundOff(e.target.checked);
                    }}
                    className="rounded border-slate-300 text-[#6E1D1D] focus:ring-[#6E1D1D]"
                  />
                  Auto
                </label>
              </span>
              <div className="flex items-center gap-1 w-32">
                <span className="text-slate-400">₹</span>
                {autoRoundOff ? (
                  <span
                    className="w-full rounded border border-slate-100 bg-slate-50 px-2 py-1 text-right text-xs font-medium text-slate-700"
                    title="Calculated automatically — untick Auto to type your own"
                  >
                    {calculations.roundOffRupees > 0 ? '+' : ''}
                    {calculations.roundOffRupees.toFixed(2)}
                  </span>
                ) : (
                  <input
                    type="number"
                    step="any"
                    value={roundOffRupees || ''}
                    onChange={(e) => setRoundOffRupees(parseFloat(e.target.value) || 0)}
                    placeholder="0.00"
                    className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-right text-xs focus:border-[#6E1D1D] outline-none"
                  />
                )}
              </div>
            </div>

            <div className="flex justify-between border-t-2 border-slate-300 pt-3 text-sm font-bold text-[#6E1D1D]">
              <span>Total Invoice Amount:</span>
              <span className="text-base">
                ₹{calculations.grandTotalRupees.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
          </div>
        </div>
      </div>

      </form>

      {/* Add Site popup — same site card as the Sales "Create Quotation" page */}
      <AddSiteModal
        open={siteModalMode !== null}
        initialLines={siteModalMode === 'edit' ? siteRowsForEdit : undefined}
        onClose={() => setSiteModalMode(null)}
        onAdd={handleSitesSaved}
      />

      {/* Create Party popup — same fields as Add Vendor, worded for a client */}
      {partyModalOpen && (
        <VendorForm
          vendor={null}
          variant="client"
          saving={creatingParty}
          onClose={() => setPartyModalOpen(false)}
          onSubmit={handleCreateParty}
        />
      )}

      {/* Bank Account Creation Modal */}
      {bankModalOpen && (
        <BankAccountModal
          isOpen={bankModalOpen}
          onClose={() => setBankModalOpen(false)}
          onSuccess={(newAcc) => {
            fetchBankAccounts();
            setSelectedBankAccountId(newAcc.id);
            setBankName(newAcc.bankName);
            setAccountHolderName(newAcc.accountHolderName);
            setAccountNumber(newAcc.accountNumber);
            setIfsc(newAcc.ifsc);
            setBranch(newAcc.branch);
          }}
        />
      )}
    </>
  );
}
