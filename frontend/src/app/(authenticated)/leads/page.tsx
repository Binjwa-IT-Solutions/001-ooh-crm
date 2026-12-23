'use client';

import { useState, useEffect, useRef, useMemo, Suspense } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/shared/auth/auth-context';
import { useLeads } from '@/modules/leads/hooks/use-leads';
import { leadsApi } from '@/modules/leads/api';
import { api } from '@/shared/api/client';
import { ApiError } from '@/shared/api/errors';
import { LeadStatus, LeadSource, Lead, LogCallValues, CONTACT_OUTCOMES, CONTACT_OUTCOME_STYLES, wasSlaReleased, type ContactOutcome } from '@/modules/leads/types';
import { Card, Button, Badge, Spinner, Field, SelectField, Alert, Modal, TextAreaField } from '@/shared/ui';
import LogCallModal from '@/modules/leads/component/log-call-modal';
import QuickLogActionModal from '@/modules/leads/component/quick-log-action-modal';
import EditLeadModal from '@/modules/leads/component/edit-lead-modal';
import { Timer, CheckCircle2, AlertCircle, Building2, Phone, Mail, MapPin, Info, Clock, ArrowUpDown, Download, Plus, ChevronDown, X, Check, Pencil, RotateCw, XCircle } from 'lucide-react';

const STATUS_STYLES: Record<string, string> = {
  New: 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300',
  Contacted: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
  Interested: 'border-cyan-200 bg-cyan-50 text-cyan-700 dark:border-cyan-800 dark:bg-cyan-950/50 dark:text-cyan-300',
  Qualified: 'border-purple-200 bg-purple-50 text-purple-700 dark:border-purple-800 dark:bg-purple-950/50 dark:text-purple-300',
  'Proposal Sent': 'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300',
  Negotiation: 'border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-800 dark:bg-orange-950/50 dark:text-orange-300',
  Won: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300',
  Lost: 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300',
  Duplicate: 'border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/50 dark:text-red-300',
  duplicate: 'border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/50 dark:text-red-300',
  Rejected: 'border-slate-300 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

type FollowUpFilter = '' | 'today' | 'upcoming' | 'missed';

/** Reads the follow-up filter from the URL; null when neither param is present. */
function parseFollowUpParam(followUp?: string | null, overdue?: string | null): FollowUpFilter | null {
  if (followUp === 'today' || followUp === 'upcoming' || followUp === 'missed') return followUp;
  if (followUp === '') return '';
  if (overdue !== null && overdue !== undefined) return overdue === 'true' ? 'missed' : '';
  return null;
}

/* Status-filter value for a contact outcome, e.g. "Contacted:Call Back". */
const OUTCOME_FILTER_PREFIX = 'Contacted:';

function StatusBadge({
  status,
  contactOutcome,
  contactRemark,
}: {
  status: LeadStatus;
  contactOutcome?: ContactOutcome | null;
  contactRemark?: string;
}) {
  const showOutcome = status === 'Contacted' && contactOutcome;
  return (
    <span className="inline-flex items-center gap-1">
      <span
        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${
          STATUS_STYLES[status] ?? 'border-red-200 bg-red-50 text-red-700'
        }`}
      >
        {status}
      </span>
      {showOutcome && (
        <span
          title={contactRemark ? `Remark: ${contactRemark}` : undefined}
          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${CONTACT_OUTCOME_STYLES[contactOutcome]}`}
        >
          {contactOutcome}
        </span>
      )}
    </span>
  );
}

function formatDateTime(dateStr?: string | Date | null) {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function formatDate(dateStr?: string | Date | null) {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

let toastIdCounter = 0;

function getOverdueDetails(dateStr?: string | Date | null, now?: number) {
  if (!dateStr) return null;
  const d = new Date(dateStr);
  d.setHours(23, 59, 59, 999);
  const currentMs = now ?? Date.now();
  const diffMs = currentMs - d.getTime();
  if (diffMs <= 0) return null;
  const hours = Math.floor(diffMs / (1000 * 60 * 60));
  const days = Math.floor(hours / 24);
  if (days > 0) return `${days}d overdue`;
  return `1d overdue`;
}

function SlaCountdown({ end }: { end?: string | null }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!end) return;
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [end]);

  if (!end) return null;
  const endMs = new Date(end).getTime();
  const diff = endMs - now;
  if (diff <= 0) {
    return (
      <span className="inline-flex items-center rounded px-1.5 py-0.5 text-xs font-semibold bg-rose-100 text-rose-700 border border-rose-200 dark:bg-rose-950 dark:text-rose-300 dark:border-rose-900 shrink-0">
        SLA Breach
      </span>
    );
  }

  const hours = Math.floor(diff / (1000 * 60 * 60));
  const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  const seconds = Math.floor((diff % (1000 * 60)) / 1000);

  if (hours > 0) {
    return (
      <span className="inline-flex items-center text-xs font-medium text-[#8B2424] dark:text-red-400 shrink-0">
        <Timer className="w-3.5 h-3.5 inline mr-1 shrink-0" />
        {hours}h {minutes}m
      </span>
    );
  }

  return (
    <span className="inline-flex items-center text-xs font-medium text-[#8B2424] dark:text-red-400 shrink-0">
      <Timer className="w-3.5 h-3.5 inline mr-1 shrink-0" />
      {minutes}m {String(seconds).padStart(2, '0')}s
    </span>
  );
}

function SearchableCitySelect({
  label,
  value,
  options,
  placeholder = 'All Cities',
  onChange,
}: {
  label: string;
  value: string;
  options: string[];
  placeholder?: string;
  onChange: (value: string) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState(value);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSearchTerm(value);
  }, [value]);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        setIsOpen(false);
        setSearchTerm(value);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [value]);

  const filtered = useMemo(() => {
    if (!searchTerm.trim()) return options;
    const term = searchTerm.toLowerCase().trim();
    return options.filter((o) => o.toLowerCase().includes(term));
  }, [options, searchTerm]);

  const handleSelect = (city: string) => {
    onChange(city);
    setSearchTerm(city);
    setIsOpen(false);
  };

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    onChange('');
    setSearchTerm('');
    setIsOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (filtered.length > 0) {
        handleSelect(filtered[0]);
      } else if (searchTerm.trim()) {
        handleSelect(searchTerm.trim());
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
      setSearchTerm(value);
    }
  };

  return (
    <div ref={containerRef} className="space-y-1.5 relative">
      <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
        {label}
      </label>
      <div className="relative">
        <input
          type="text"
          value={isOpen ? searchTerm : value || ''}
          placeholder={value ? value : placeholder}
          onFocus={() => {
            setSearchTerm(value);
            setIsOpen(true);
          }}
          onChange={(e) => {
            setSearchTerm(e.target.value);
            if (!isOpen) setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 pr-14 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-primary dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:border-slate-300"
        />
        <div className="absolute right-2.5 top-3 flex items-center gap-1.5">
          {value ? (
            <button
              type="button"
              onClick={handleClear}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              title="Clear city"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => {
              if (isOpen) {
                setIsOpen(false);
                setSearchTerm(value);
              } else {
                setIsOpen(true);
              }
            }}
            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5"
          >
            <ChevronDown className={`w-4 h-4 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>

      {isOpen && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-56 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-800 dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800/60">
          <button
            type="button"
            onClick={() => handleSelect('')}
            className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors ${
              !value ? 'font-semibold text-primary dark:text-red-400 bg-slate-50/80 dark:bg-slate-800/40' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <span>All Cities</span>
            {!value && <Check className="w-3.5 h-3.5 text-primary" />}
          </button>

          <div className="py-0.5">
            {filtered.map((cityOption) => {
              const isSelected = value.toLowerCase() === cityOption.toLowerCase();
              return (
                <button
                  key={cityOption}
                  type="button"
                  onClick={() => handleSelect(cityOption)}
                  className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors ${
                    isSelected ? 'font-semibold text-primary dark:text-red-400 bg-slate-50/80 dark:bg-slate-800/40' : 'text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <span>{cityOption}</span>
                  {isSelected && <Check className="w-3.5 h-3.5 text-primary" />}
                </button>
              );
            })}
          </div>

          {filtered.length === 0 && searchTerm.trim() && (
            <button
              type="button"
              onClick={() => handleSelect(searchTerm.trim())}
              className="w-full text-left px-3 py-2 text-xs text-primary hover:bg-slate-50 dark:hover:bg-slate-800/60 font-semibold transition-colors"
            >
              Filter by &ldquo;{searchTerm.trim()}&rdquo;
            </button>
          )}
        </div>
      )}
    </div>
  );
}

type LeadsTab = 'my-leads' | 'team' | 'unclaimed' | 'all' | 'rejected';
const LEADS_TABS: LeadsTab[] = ['my-leads', 'team', 'unclaimed', 'all', 'rejected'];

function LeadsContent() {
  const searchParams = useSearchParams();
  const { user } = useAuth();
  const isManagerOrAdmin = ['admin', 'manager'].includes(user?.role?.toLowerCase() || '');
  // Sales Manager: a "Team Leads" tab with the leads of the people who report to them.
  const isSalesManager = ['sales_manager', 'sales_team_lead'].includes(user?.role?.toLowerCase() ?? '');

  const urlStatus = searchParams?.get('status') as LeadStatus | null;
  const urlTab = searchParams?.get('tab') as LeadsTab | null;
  const urlSearch = searchParams?.get('search');
  // ?followUp=today|upcoming|missed; the older ?overdue=true means "missed".
  const urlFollowUp = parseFollowUpParam(searchParams?.get('followUp'), searchParams?.get('overdue'));

  const [activeTab, setActiveTab] = useState<LeadsTab>(() => {
    if (urlTab && LEADS_TABS.includes(urlTab)) {
      return urlTab;
    }
    return 'my-leads';
  });

  // Filters
  const [search, setSearch] = useState(() => urlSearch || '');
  const [status, setStatus] = useState<LeadStatus | ''>(() => urlStatus || '');
  const [city, setCity] = useState('');
  const [source, setSource] = useState<LeadSource | ''>('');
  const [followUp, setFollowUp] = useState<FollowUpFilter>(() => urlFollowUp ?? '');
  const [contacted, setContacted] = useState<'' | 'yes' | 'no'>('');
  // Sub-status of Contacted, chosen from the Status filter (e.g. "Contacted · Call Back").
  const [contactOutcome, setContactOutcome] = useState<ContactOutcome | ''>('');
  // Unclaimed pool: leads returned after a breached 24h claim, or fresh ones.
  const [slaPool, setSlaPool] = useState<'' | 'breached' | 'fresh'>('');
  const [sortBy, setSortBy] = useState<'nextActionDate' | 'createdAt' | ''>('');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);

  // Sync state when URL params change
  useEffect(() => {
    const s = searchParams?.get('status') as LeadStatus | null;
    const t = searchParams?.get('tab') as LeadsTab | null;
    const q = searchParams?.get('search');
    const f = parseFollowUpParam(searchParams?.get('followUp'), searchParams?.get('overdue'));

    if (s !== null) {
      setStatus(s || '');
      setContactOutcome('');
      setPage(1);
    }
    if (t && LEADS_TABS.includes(t)) {
      setActiveTab(t);
      setPage(1);
    }
    if (q !== null) {
      setSearch(q || '');
      setPage(1);
    }
    if (f !== null) {
      setFollowUp(f);
      if (f) {
        setSortBy('nextActionDate');
        setSortDir('asc');
      }
      setPage(1);
    }
  }, [searchParams]);

  const [claimedIds, setClaimedIds] = useState<string[]>([]);
  const [toastList, setToastList] = useState<Array<{ id: number; message: string; type?: 'success' | 'error' }>>([]);

  const [logModalOpen, setLogModalOpen] = useState(false);
  const [logTargetId, setLogTargetId] = useState<string | null>(null);

  // Reject Modal State
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [rejectTargetId, setRejectTargetId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState<string>('Spam / Bot / Fake Number');
  const [rejectCustomNote, setRejectCustomNote] = useState<string>('');
  const [isRejecting, setIsRejecting] = useState(false);

  // Claim Review Modal State
  const [claimReviewLead, setClaimReviewLead] = useState<Lead | null>(null);
  const [isClaiming, setIsClaiming] = useState(false);

  // Edit Lead Modal State
  const [editTargetLead, setEditTargetLead] = useState<Lead | null>(null);

  // Executive Summary & Agent Filter State (For Admin & Manager)
  const [selectedAgentId, setSelectedAgentId] = useState<string>('');
  // Team Leads: one team member, or everyone on the team
  const [teamMemberId, setTeamMemberId] = useState<string>('');
  const [teamMembers, setTeamMembers] = useState<{ _id: string; name: string; email: string; role: string; status: string }[]>([]);
  const [agentOptions, setAgentOptions] = useState<{ _id: string; name: string; email: string; role: string }[]>([]);
  const [stats, setStats] = useState<{
    totalActive: number;
    overdueCount: number;
    unclaimedCount: number;
    wonCount: number;
    wonRevenue: number;
  } | null>(null);

  // Status filter options depend on the tab: Unclaimed is always New and Rejected is
  // always Rejected (no status filter there); Contacted and its outcomes are only
  // useful on My Leads.
  const statusOptions = useMemo(() => {
    const base = [
      { label: 'New', value: 'New' },
      { label: 'Interested', value: 'Interested' },
      { label: 'Qualified', value: 'Qualified' },
      { label: 'Proposal Sent', value: 'Proposal Sent' },
      { label: 'Negotiation', value: 'Negotiation' },
      { label: 'Won', value: 'Won' },
      { label: 'Lost', value: 'Lost' },
    ];
    if (activeTab !== 'my-leads' && activeTab !== 'team') return base;
    return [
      base[0],
      { label: 'Contacted (all)', value: 'Contacted' },
      ...CONTACT_OUTCOMES.map((o) => ({
        label: `Contacted · ${o}`,
        value: `${OUTCOME_FILTER_PREFIX}${o}`,
      })),
      ...base.slice(1),
    ];
  }, [activeTab]);
  const showStatusFilter = activeTab === 'my-leads' || activeTab === 'team' || activeTab === 'all';
  // A status picked on another tab that this tab does not offer is not applied.
  const effectiveStatus: LeadStatus | '' =
    showStatusFilter && statusOptions.some((o) => o.value === status) ? status : '';
  const effectiveOutcome: ContactOutcome | '' = activeTab === 'my-leads' || activeTab === 'team' ? contactOutcome : '';
  const effectiveSlaPool = activeTab === 'unclaimed' ? slaPool : '';

  const filters = {
    search,
    status: activeTab === 'rejected' ? ('Rejected' as LeadStatus) : effectiveStatus,
    city,
    source,
    page,
    limit: 25,
    ...(activeTab === 'unclaimed' ? { unassigned: true } : {}),
    ...(activeTab === 'my-leads' ? { assignedToMe: true } : {}),
    ...(activeTab === 'team' ? { team: true, ...(teamMemberId ? { assignedTo: teamMemberId } : {}) } : {}),
    ...(selectedAgentId && activeTab === 'all' ? { assignedTo: selectedAgentId } : {}),
    ...(followUp && activeTab !== 'unclaimed' && activeTab !== 'rejected' ? { followUp } : {}),
    // Sorting is a My Leads / All Leads control: Unclaimed is always newest first
    // and Rejected has its own order, so a sort chosen elsewhere must not leak in.
    ...(sortBy && activeTab !== 'unclaimed' && activeTab !== 'rejected' ? { sortBy, sortDir } : {}),
    ...(contacted && activeTab !== 'unclaimed' && activeTab !== 'rejected' ? { contacted } : {}),
    ...(effectiveOutcome ? { contactOutcome: effectiveOutcome } : {}),
    ...(effectiveSlaPool ? { slaPool: effectiveSlaPool } : {}),
  };

  const pollInterval = activeTab === 'unclaimed' ? 15000 : undefined;

  const { data, isLoading, error, mutate } = useLeads(filters, pollInterval);

  const [currentTime, setCurrentTime] = useState(() => Date.now());
  const [availableCities, setAvailableCities] = useState<string[]>(['Indore', 'Mumbai', 'Bhopal', 'New Delhi']);

  useEffect(() => {
    if (isManagerOrAdmin) {
      leadsApi.listAgents()
        .then((res) => {
          if (res.agents) setAgentOptions(res.agents);
        })
        .catch(() => {});
    }
  }, [isManagerOrAdmin]);

  useEffect(() => {
    if (isSalesManager) {
      leadsApi.listTeamMembers()
        .then((res) => setTeamMembers(res.members || []))
        .catch(() => {});
    }
  }, [isSalesManager]);

  useEffect(() => {
    if (isManagerOrAdmin && activeTab === 'all') {
      leadsApi.getStats()
        .then((res) => setStats(res))
        .catch(() => {});
    }
  }, [isManagerOrAdmin, activeTab, data]);

  useEffect(() => {
    leadsApi.getCities()
      .then((res) => {
        if (res.data && res.data.length > 0) {
          setAvailableCities(res.data);
        }
      })
      .catch(() => {
        // Fallback default cities preserved
      });
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const [menuAnchor, setMenuAnchor] = useState<{
    lead: Lead;
    rect: { top: number; bottom: number; right: number };
  } | null>(null);

  useEffect(() => {
    if (!menuAnchor) return;
    const handleClose = () => setMenuAnchor(null);
    document.addEventListener('click', handleClose);
    window.addEventListener('scroll', handleClose, true);
    window.addEventListener('resize', handleClose);
    return () => {
      document.removeEventListener('click', handleClose);
      window.removeEventListener('scroll', handleClose, true);
      window.removeEventListener('resize', handleClose);
    };
  }, [menuAnchor]);

  function showToast(message: string, type: 'success' | 'error' = 'success') {
    const id = ++toastIdCounter;
    setToastList((t) => [...t, { id, message, type }]);
    setTimeout(() => setToastList((t) => t.filter((x) => x.id !== id)), 4500);
  }

  const handleClaim = async (leadId: string) => {
    setClaimedIds((s) => Array.from(new Set([...s, leadId])));
    try {
      await leadsApi.claimLead(leadId);
      showToast('Lead claimed', 'success');
      await mutate();
    } catch (err: unknown) {
      setClaimedIds((s) => s.filter((id) => id !== leadId));
      // Only a 409 means someone else got it first; show anything else as it is.
      if (!(err instanceof ApiError) || err.status !== 409) {
        showToast(err instanceof Error ? err.message : 'Could not claim this lead.', 'error');
        await mutate();
        return;
      }
      try {
        const current = await leadsApi.getLead(leadId);
        const claimer = (current as any).assignedTo?.name || (current as any).claimedBy?.name;
        showToast(claimer ? `Already claimed by ${claimer}` : 'Conflict: Another agent claimed this lead', 'error');
      } catch {
        showToast('Conflict: Another agent has already claimed this lead.', 'error');
      }
      await mutate();
    }
  };

  const openLogModal = (leadId: string) => {
    setLogTargetId(leadId);
    setLogModalOpen(true);
  };

  const submitLogFollowUp = async (payload: LogCallValues) => {
    if (!logTargetId) return;
    try {
      await leadsApi.logFollowUp(logTargetId, payload);
      showToast('Action record saved', 'success');
      await mutate();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Failed to save action', 'error');
    }
  };

  const openRejectModal = (leadId: string) => {
    setRejectTargetId(leadId);
    setRejectReason('Client Not Genuine / Fake Inquiry');
    setRejectCustomNote('');
    setRejectModalOpen(true);
  };

  const handleConfirmReject = async () => {
    if (!rejectTargetId) return;
    setIsRejecting(true);
    try {
      const finalReason = rejectReason === 'Other' && rejectCustomNote.trim()
        ? `Other: ${rejectCustomNote.trim()}`
        : rejectReason;
      await leadsApi.changeStatus(rejectTargetId, { status: 'Rejected', lostReason: finalReason });
      showToast('Lead marked as Rejected and moved to Rejected tab', 'success');
      setRejectModalOpen(false);
      await mutate();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Failed to reject lead', 'error');
    } finally {
      setIsRejecting(false);
    }
  };

  // Contacted (with outcome + optional remark) modal state & handlers
  const [contactTargetLead, setContactTargetLead] = useState<Lead | null>(null);
  const [contactOutcomeChoice, setContactOutcomeChoice] = useState<ContactOutcome | ''>('');
  const [contactRemarkText, setContactRemarkText] = useState('');
  const [isSavingContact, setIsSavingContact] = useState(false);

  const openContactModal = (lead: Lead) => {
    setContactTargetLead(lead);
    const alreadyContacted = lead.status === 'Contacted' && lead.contactOutcome;
    setContactOutcomeChoice(alreadyContacted ? lead.contactOutcome! : '');
    // Keep the saved remark so re-saving the outcome doesn't wipe it.
    setContactRemarkText(alreadyContacted ? lead.contactRemark || '' : '');
    setIsSavingContact(false);
  };

  const handleConfirmContact = async () => {
    if (!contactTargetLead || !contactOutcomeChoice) return;
    setIsSavingContact(true);
    try {
      await leadsApi.setContactOutcome(contactTargetLead._id || contactTargetLead.id, {
        outcome: contactOutcomeChoice,
        remark: contactRemarkText.trim() || undefined,
      });
      showToast(`Lead marked as Contacted — ${contactOutcomeChoice}`, 'success');
      setContactTargetLead(null);
      await mutate();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Failed to save contact outcome', 'error');
    } finally {
      setIsSavingContact(false);
    }
  };

  // Release / Unclaim to pool state & handlers
  const [releaseModalOpen, setReleaseModalOpen] = useState(false);
  const [releaseTargetId, setReleaseTargetId] = useState<string | null>(null);
  const [releaseReason, setReleaseReason] = useState<string>('Client Inactive / Unreachable after multiple attempts');
  const [releaseCustomNote, setReleaseCustomNote] = useState<string>('');
  const [isReleasing, setIsReleasing] = useState(false);

  const openReleaseModal = (leadId: string) => {
    setReleaseTargetId(leadId);
    setReleaseReason('Client Inactive / Unreachable after multiple attempts');
    setReleaseCustomNote('');
    setReleaseModalOpen(true);
  };

  const handleConfirmRelease = async () => {
    if (!releaseTargetId) return;
    setIsReleasing(true);
    try {
      const finalRemarks = releaseReason === 'Other' && releaseCustomNote.trim()
        ? `Other: ${releaseCustomNote.trim()}`
        : releaseReason;
      await leadsApi.updateLead(releaseTargetId, {
        assignedTo: null,
        remarks: `Moved to Unclaimed Pool: ${finalRemarks}`,
      });
      showToast('Lead released back to Unclaimed pool', 'success');
      setReleaseModalOpen(false);
      await mutate();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Failed to release lead', 'error');
    } finally {
      setIsReleasing(false);
    }
  };

  const handleRestore = async (leadId: string) => {
    try {
      const restored = await leadsApi.changeStatus(leadId, { status: 'New' });
      const owner = restored.assignedTo?.name || restored.claimedBy?.name;
      showToast(
        owner ? `Lead restored to ${owner}'s leads (${restored.status})` : 'Lead restored to the Unclaimed pool',
        'success',
      );
      await mutate();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Failed to restore lead', 'error');
    }
  };

  const [isExporting, setIsExporting] = useState(false);
  const [quickLogModalOpen, setQuickLogModalOpen] = useState(false);

  const handleExportCsv = async () => {
    try {
      setIsExporting(true);
      const queryParams = new URLSearchParams();
      if (activeTab === 'unclaimed') queryParams.set('unassigned', 'true');
      if (activeTab === 'my-leads') queryParams.set('assignedToMe', 'true');
      if (contacted && activeTab !== 'unclaimed' && activeTab !== 'rejected') queryParams.set('contacted', contacted);
      if (activeTab === 'rejected') queryParams.set('status', 'Rejected');
      else if (effectiveStatus) queryParams.set('status', effectiveStatus);
      if (effectiveOutcome) queryParams.set('contactOutcome', effectiveOutcome);
      if (effectiveSlaPool) queryParams.set('slaPool', effectiveSlaPool);
      if (followUp && activeTab !== 'unclaimed' && activeTab !== 'rejected') queryParams.set('followUp', followUp);
      if (city) queryParams.set('city', city);
      if (source) queryParams.set('source', source);
      if (search) queryParams.set('search', search);

      const queryString = queryParams.toString() ? `?${queryParams.toString()}` : '';
      const blob = await api.getBlob(`/api/leads/export${queryString}`);

      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const timestamp = new Date().toISOString().slice(0, 10);
      a.download = `leads_export_${timestamp}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      showToast('Leads exported successfully!', 'success');
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Failed to export leads', 'error');
    } finally {
      setIsExporting(false);
    }
  };

  // Just-claimed leads are hidden from the Unclaimed pool only (optimistic removal).
  // On My Leads / All they must show — that is where a claimed lead belongs.
  const displayedLeads =
    activeTab === 'unclaimed'
      ? (data?.data ?? []).filter((l) => !claimedIds.includes(l._id || l.id))
      : (data?.data ?? []);

  return (
    <div className="space-y-6 pb-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold text-slate-900 dark:text-white">Leads</h1>
        <div className="flex items-center gap-3">
          {isManagerOrAdmin && (
            <Button
              variant="secondary"
              onClick={handleExportCsv}
              disabled={isExporting}
              className="!h-9 !px-3.5 inline-flex items-center gap-1.5 text-xs font-medium border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              {isExporting ? <Spinner className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
              <span>{isExporting ? 'Exporting...' : 'Export CSV'}</span>
            </Button>
          )}
          <Button
            variant="ghost"
            onClick={() => setQuickLogModalOpen(true)}
            className="!h-9 !px-3.5 inline-flex items-center gap-1.5 text-xs font-semibold bg-primary-100 text-primary border border-primary/25 hover:bg-[#F2CACA] dark:bg-primary-100/20 dark:text-red-300 dark:border-red-800 shadow-2xs transition-colors"
          >
            <Plus className="w-3.5 h-3.5 shrink-0 text-primary dark:text-red-300" />
            <span>Log Action</span>
          </Button>
          <Link href="/leads/new">
            <Button className="!h-9 text-xs">Add Lead</Button>
          </Link>
        </div>
      </div>

      <div className="flex gap-4 border-b border-border-subtle">
        <button
          onClick={() => { setActiveTab('my-leads'); setPage(1); }}
          className={`h-11 px-4 text-sm font-medium border-b-2 transition-colors ${
            activeTab === 'my-leads'
              ? 'border-primary text-primary'
              : 'border-transparent text-text-secondary hover:text-text-primary'
          }`}
        >
          My Leads
        </button>
        {isSalesManager && (
          <button
            onClick={() => { setActiveTab('team'); setPage(1); }}
            className={`h-11 px-4 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 ${
              activeTab === 'team'
                ? 'border-primary text-primary'
                : 'border-transparent text-text-secondary hover:text-text-primary'
            }`}
          >
            Team Leads
            {teamMembers.length > 0 && <Badge>{teamMembers.length}</Badge>}
          </button>
        )}
        <button
          onClick={() => { setActiveTab('unclaimed'); setPage(1); }}
          className={`h-11 px-4 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 ${
            activeTab === 'unclaimed'
              ? 'border-primary text-primary'
              : 'border-transparent text-text-secondary hover:text-text-primary'
          }`}
        >
          Unclaimed
          <Badge>Live</Badge>
        </button>
        {isManagerOrAdmin && (
          <button
            onClick={() => { setActiveTab('all'); setPage(1); }}
            className={`h-11 px-4 text-sm font-medium border-b-2 transition-colors ${
              activeTab === 'all'
                ? 'border-primary text-primary'
                : 'border-transparent text-text-secondary hover:text-text-primary'
            }`}
          >
            All Leads (Team)
          </button>
        )}
        <button
          onClick={() => { setActiveTab('rejected'); setPage(1); }}
          className={`h-11 px-4 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 ${
            activeTab === 'rejected'
              ? 'border-primary text-primary dark:border-rose-400 dark:text-rose-400 font-semibold'
              : 'border-transparent text-text-secondary hover:text-text-primary'
          }`}
        >
          Rejected Leads
        </button>
      </div>

      {/* Executive KPI Summary Cards (All Leads Tab for Admin & Manager) */}
      {isManagerOrAdmin && activeTab === 'all' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Card 1: Active Pipeline */}
          <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Active Pipeline</p>
              <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
                {stats ? stats.totalActive : '-'}
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5">Assigned & in-progress</p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400 flex items-center justify-center shrink-0">
              <Building2 className="w-5 h-5" />
            </div>
          </div>

          {/* Card 2: Team Overdue */}
          <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Team Overdue</p>
              <p className="text-2xl font-bold text-rose-600 dark:text-rose-400 mt-1">
                {stats ? stats.overdueCount : '-'}
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5">Missed follow-up schedule</p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400 flex items-center justify-center shrink-0">
              <AlertCircle className="w-5 h-5" />
            </div>
          </div>

          {/* Card 3: Unclaimed Pool */}
          <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Unclaimed Pool</p>
              <p className="text-2xl font-bold text-amber-600 dark:text-amber-400 mt-1">
                {stats ? stats.unclaimedCount : '-'}
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5">Live unassigned inquiries</p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Timer className="w-5 h-5" />
            </div>
          </div>

          {/* Card 4: Won Deals & Value */}
          <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Won Deals</p>
              <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
                {stats ? stats.wonCount : '-'}
              </p>
              <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium mt-0.5">
                Successfully converted
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-5 h-5" />
            </div>
          </div>
        </div>
      )}

      <Card className={`grid grid-cols-1 gap-6 p-6 md:grid-cols-2 ${(isManagerOrAdmin && activeTab === 'all') || activeTab === 'team' ? 'xl:grid-cols-5' : 'xl:grid-cols-4'}`}>
        <Field
          label="Search"
          placeholder="Company or Mobile"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
        />
        {showStatusFilter && (
          <SelectField
            label="Status"
            options={statusOptions}
            value={effectiveOutcome ? `${OUTCOME_FILTER_PREFIX}${effectiveOutcome}` : effectiveStatus}
            onChange={(e) => {
              const v = e.target.value;
              if (v.startsWith(OUTCOME_FILTER_PREFIX)) {
                setStatus('Contacted');
                setContactOutcome(v.slice(OUTCOME_FILTER_PREFIX.length) as ContactOutcome);
              } else {
                setStatus(v as LeadStatus);
                setContactOutcome('');
              }
              setPage(1);
            }}
            placeholder="All Statuses"
          />
        )}
        {activeTab === 'unclaimed' && (
          <SelectField
            label="Pool"
            options={[
              { label: 'SLA breached — returned to pool', value: 'breached' },
              { label: 'Fresh — never claimed past SLA', value: 'fresh' },
            ]}
            value={slaPool}
            onChange={(e) => { setSlaPool(e.target.value as '' | 'breached' | 'fresh'); setPage(1); }}
            placeholder="All Unclaimed Leads"
          />
        )}
        <SelectField
          label="Source"
          options={[
            { label: 'JustDial', value: 'JustDial' },
            { label: 'Website', value: 'Website' },
            { label: 'WhatsApp', value: 'WhatsApp' },
            { label: 'Facebook', value: 'Facebook' },
            { label: 'Instagram', value: 'Instagram' },
            { label: 'Email', value: 'Email' },
            { label: 'Referral', value: 'Referral' },
            { label: 'Manual', value: 'Manual' },
            { label: 'Finance (Invoice party)', value: 'Finance' },
          ]}
          value={source}
          onChange={(e) => { setSource(e.target.value as LeadSource); setPage(1); }}
          placeholder="All Sources"
        />
        <SearchableCitySelect
          label="City"
          options={availableCities}
          value={city}
          onChange={(newCity) => { setCity(newCity); setPage(1); }}
          placeholder="All Cities"
        />
        {activeTab === 'team' && (
          <SelectField
            label="Team Member"
            options={teamMembers.map((m) => ({
              label: m.status === 'Active' ? m.name : `${m.name} (${m.status})`,
              value: m._id,
            }))}
            value={teamMemberId}
            onChange={(e) => { setTeamMemberId(e.target.value); setPage(1); }}
            placeholder="Whole team"
          />
        )}
        {isManagerOrAdmin && activeTab === 'all' && (
          <SelectField
            label="Assigned Agent"
            options={[
              { label: 'All Agents', value: '' },
              ...agentOptions.map((a) => ({ label: `${a.name} (${a.role})`, value: a._id })),
            ]}
            value={selectedAgentId}
            onChange={(e) => { setSelectedAgentId(e.target.value); setPage(1); }}
            placeholder="All Agents"
          />
        )}
      </Card>

      {activeTab !== 'unclaimed' && activeTab !== 'rejected' && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-1">
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Follow-ups: by next follow-up date (open leads only) */}
            <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-0.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <span className="flex items-center gap-1 pl-2 pr-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                <Clock className="w-3.5 h-3.5" />
                Follow-ups
              </span>
              {([
                { value: '', label: 'All', title: undefined },
                { value: 'today', label: "Today's", title: 'Follow-up due today' },
                { value: 'upcoming', label: 'Upcoming', title: 'Follow-up due after today' },
                { value: 'missed', label: 'Missed', title: 'Follow-up date has passed (open leads)' },
              ] as const).map((opt) => (
                <button
                  key={opt.value || 'all'}
                  type="button"
                  title={opt.title}
                  onClick={() => {
                    setFollowUp(opt.value);
                    // Sort by follow-up date while a follow-up filter is on.
                    if (opt.value) {
                      setSortBy('nextActionDate');
                      setSortDir('asc');
                    } else if (sortBy === 'nextActionDate') {
                      setSortBy('');
                    }
                    setPage(1);
                  }}
                  className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-semibold transition ${
                    followUp === opt.value
                      ? opt.value === 'missed'
                        ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                        : opt.value === 'today'
                          ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                          : opt.value === 'upcoming'
                            ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                            : 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-100'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {opt.value === 'missed' && (
                    <AlertCircle className={`w-3.5 h-3.5 ${followUp === 'missed' ? 'text-rose-600 dark:text-rose-400' : 'text-slate-400'}`} />
                  )}
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Contacted / not contacted */}
            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              {([
                { value: '', label: 'All' },
                { value: 'no', label: 'Not contacted' },
                { value: 'yes', label: 'Contacted' },
              ] as const).map((opt) => (
                <button
                  key={opt.value || 'all'}
                  type="button"
                  onClick={() => {
                    setContacted(opt.value);
                    setPage(1);
                  }}
                  title={
                    opt.value === 'no'
                      ? 'Still New — no call or follow-up logged yet'
                      : opt.value === 'yes'
                        ? 'At least one call / follow-up logged'
                        : undefined
                  }
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition ${
                    contacted === opt.value
                      ? opt.value === 'no'
                        ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                        : opt.value === 'yes'
                          ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                          : 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-100'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {activeTab === 'my-leads' && !sortBy && (
              <span className="text-[11px] text-slate-400 dark:text-slate-500">Sorted: most recently claimed first</span>
            )}

            {sortBy === 'nextActionDate' && (
              <button
                type="button"
                onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                title="Click to toggle sort direction"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:bg-slate-900 dark:border-slate-800 dark:text-slate-300 shadow-xs transition"
              >
                <ArrowUpDown className="w-3.5 h-3.5 text-[#8B2424] dark:text-red-400" />
                <span>Sort: {sortDir === 'asc' ? 'Closest / Overdue First (Urgent)' : 'Furthest Next Action First'}</span>
              </button>
            )}
          </div>

          {(followUp || sortBy || search || status || city || source || contacted || contactOutcome || (activeTab === 'team' && teamMemberId)) && (
            <button
              type="button"
              onClick={() => {
                setFollowUp('');
                setTeamMemberId('');
                setContacted('');
                setContactOutcome('');
                setSortBy('');
                setSortDir('asc');
                setSearch('');
                setStatus('');
                setCity('');
                setSource('');
                setPage(1);
              }}
              className="text-xs text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 underline font-medium"
            >
              Reset All Filters
            </button>
          )}
        </div>
      )}

      {error ? (
        <Alert tone="error" title="Error Loading Leads">
          {error.message}
        </Alert>
      ) : isLoading && !data ? (
        <div className="py-12 flex justify-center"><Spinner label="Loading leads..." /></div>
      ) : data?.data.length === 0 ? (
        <div className="py-12 text-center text-slate-500">No leads found.</div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-600 dark:text-slate-300 min-w-[980px]">
              <thead className="bg-slate-50 text-slate-500 dark:bg-slate-800/50 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Company</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Contact</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Status</th>
                  <th
                    className={`px-4 py-3 font-medium whitespace-nowrap ${
                      activeTab !== 'unclaimed' && activeTab !== 'rejected'
                        ? 'cursor-pointer select-none hover:text-slate-700 dark:hover:text-slate-200'
                        : ''
                    }`}
                    onClick={() => {
                      if (activeTab === 'unclaimed' || activeTab === 'rejected') return;
                      if (sortBy === 'nextActionDate') {
                        setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                      } else {
                        setSortBy('nextActionDate');
                        setSortDir('asc');
                      }
                      setPage(1);
                    }}
                    title={activeTab !== 'unclaimed' && activeTab !== 'rejected' ? 'Click to sort by Next Action Date' : undefined}
                  >
                    <div className="inline-flex items-center gap-1.5">
                      <span>{activeTab === 'unclaimed' ? 'Received' : activeTab === 'rejected' ? 'Rejection Reason' : 'Next Action'}</span>
                      {activeTab !== 'unclaimed' && activeTab !== 'rejected' && (
                        <ArrowUpDown
                          className={`w-3.5 h-3.5 ${
                            sortBy === 'nextActionDate'
                              ? 'text-[#8B2424] dark:text-red-400 font-bold'
                              : 'text-slate-400 opacity-60'
                          }`}
                        />
                      )}
                    </div>
                  </th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Source</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Agent</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {displayedLeads.map((lead: Lead) => {
                  const isClosed = lead.status === 'Won' || lead.status === 'Lost' || lead.status === 'Rejected';
                  const isOverdue = !isClosed && Boolean(lead.nextActionDate && (() => {
                    const d = new Date(lead.nextActionDate);
                    d.setHours(23, 59, 59, 999);
                    return d.getTime() < currentTime;
                  })());

                  return (
                    <tr key={lead._id || lead.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="px-4 py-3 max-w-[200px]">
                        <div className="flex items-center gap-1.5 font-medium text-slate-900 dark:text-white">
                          <Link href={`/leads/${lead._id || lead.id}`} className="hover:underline truncate" title={lead.companyName}>
                            {lead.companyName}
                          </Link>
                          {Boolean(lead.cycle && lead.cycle > 1) && (
                            <span
                              title={`Repeat Client (Cycle ${lead.cycle})`}
                              className="inline-flex items-center rounded px-1 py-0.2 text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200/80 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800 shrink-0"
                            >
                              {lead.cycle}x
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 truncate" title={lead.city}>{lead.city || '-'}</div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="text-slate-900 dark:text-white font-medium">{lead.contactPerson}</div>
                        <div className="text-xs text-slate-500">{lead.mobile}</div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5 flex-nowrap">
                          <StatusBadge
                            status={lead.status}
                            contactOutcome={lead.contactOutcome}
                            contactRemark={lead.contactRemark}
                          />
                          {activeTab === 'unclaimed' && wasSlaReleased(lead) && (
                            <span
                              title={`Returned to the pool: a claim breached the 24h SLA with no action${
                                lead.slaReleasedAt ? ` (${formatDateTime(lead.slaReleasedAt)})` : ''
                              }${lead.slaReleaseCount && lead.slaReleaseCount > 1 ? ` · ${lead.slaReleaseCount} times` : ''}`}
                              className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300"
                            >
                              <Timer className="h-3 w-3" />
                              SLA breached
                              {lead.slaReleaseCount && lead.slaReleaseCount > 1 ? ` ×${lead.slaReleaseCount}` : ''}
                            </span>
                          )}
                          {activeTab !== 'unclaimed' && activeTab !== 'rejected' && ((lead.status === 'New' || lead.status === 'Contacted') && !lead.firstResponseAt && !lead.firstCallAt) && (
                            <SlaCountdown end={lead.slaTimerEnd || (lead.createdAt ? new Date(new Date(lead.createdAt).getTime() + 24 * 60 * 60 * 1000).toISOString() : null)} />
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {activeTab === 'unclaimed' ? (
                          <span className="text-xs text-slate-600 dark:text-slate-300 font-medium">
                            {formatDateTime(lead.createdAt || lead.receivedAt)}
                          </span>
                        ) : activeTab === 'rejected' ? (
                          <span className="text-xs text-rose-600 dark:text-rose-400 font-medium italic max-w-[200px] truncate block" title={lead.qualification?.lostReason || (lead.statusHistory && lead.statusHistory.length > 0 ? lead.statusHistory[lead.statusHistory.length - 1]?.reason : undefined) || 'Junk / Irrelevant'}>
                            {lead.qualification?.lostReason || (lead.statusHistory && lead.statusHistory.length > 0 ? lead.statusHistory[lead.statusHistory.length - 1]?.reason : undefined) || 'Junk / Irrelevant'}
                          </span>
                        ) : lead.nextActionDate ? (
                          (() => {
                            const overdueText = isOverdue ? getOverdueDetails(lead.nextActionDate, currentTime) : null;
                            return (
                              <div className="flex flex-col gap-0.5 items-start">
                                <span
                                  className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium ${
                                    isOverdue
                                      ? 'bg-rose-100 text-rose-700 border border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-900 font-semibold'
                                      : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                  }`}
                                >
                                  {isOverdue && <AlertCircle className="w-3 h-3 text-rose-600 dark:text-rose-400 shrink-0" />}
                                  {formatDate(lead.nextActionDate)}
                                </span>
                                {overdueText && (
                                  <span className="text-[10px] font-bold text-rose-600 dark:text-rose-400 ml-0.5">
                                    {overdueText}
                                  </span>
                                )}
                              </div>
                            );
                          })()
                        ) : (
                          <span className="text-xs text-slate-400">-</span>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">{lead.source}</td>
                      <td className="px-4 py-3 whitespace-nowrap">{lead.assignedTo?.name || lead.claimedBy?.name || 'Unassigned'}</td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {activeTab === 'unclaimed' ? (
                          <div className="flex items-center gap-2">
                            <Button variant="secondary" onClick={() => setClaimReviewLead(lead)}>
                              Claim
                            </Button>
                            <Button
                              variant="ghost"
                              className="bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-900"
                              onClick={() => openRejectModal(lead._id || lead.id)}
                            >
                              Reject
                            </Button>
                          </div>
                        ) : activeTab === 'team' ? (
                          <Link href={`/leads/${lead._id || lead.id}`}>
                            <Button
                              variant="ghost"
                              className="bg-blue-50 text-blue-700 border border-blue-200/60 hover:bg-blue-100 hover:text-blue-800 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800 dark:hover:bg-blue-900/50 text-xs px-2.5 py-1 h-8"
                            >
                              View
                            </Button>
                          </Link>
                        ) : activeTab === 'rejected' ? (
                          <div className="flex items-center gap-2">
                            <Link href={`/leads/${lead._id || lead.id}`}>
                              <Button
                                variant="ghost"
                                className="bg-blue-50 text-blue-700 border border-blue-200/60 hover:bg-blue-100 hover:text-blue-800 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800 dark:hover:bg-blue-900/50"
                              >
                                View
                              </Button>
                            </Link>
                            <Button
                              variant="secondary"
                              className="text-xs"
                              onClick={() => handleRestore(lead._id || lead.id)}
                            >
                              Restore
                            </Button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1.5 flex-nowrap" data-lead-action-menu>
                            <Link href={`/leads/${lead._id || lead.id}`}>
                              <Button
                                variant="ghost"
                                className="bg-blue-50 text-blue-700 border border-blue-200/60 hover:bg-blue-100 hover:text-blue-800 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800 dark:hover:bg-blue-900/50 text-xs px-2.5 py-1 h-8"
                              >
                                View
                              </Button>
                            </Link>

                            <Button
                              variant="ghost"
                              className="bg-primary-100 text-primary hover:bg-[#F2CACA] border border-primary/20 font-medium shadow-2xs text-xs px-2.5 py-1 h-8"
                              onClick={() => openLogModal(lead._id || lead.id)}
                            >
                              Log Action
                            </Button>

                            {/* 3-Dots More Options Menu Button */}
                            <button
                              type="button"
                              className={`inline-flex items-center justify-center h-8 w-8 rounded-lg border text-slate-600 transition-colors shadow-2xs shrink-0 ${
                                menuAnchor?.lead && (menuAnchor.lead._id || menuAnchor.lead.id) === (lead._id || lead.id)
                                  ? 'bg-slate-100 border-slate-300 text-slate-900 dark:bg-slate-800 dark:border-slate-600 dark:text-white'
                                  : 'border-slate-200 bg-white hover:text-slate-900 hover:bg-slate-100 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                              }`}
                              title="More Options"
                              onClick={(e) => {
                                e.stopPropagation();
                                const leadKey = lead._id || lead.id;
                                if (menuAnchor?.lead && (menuAnchor.lead._id || menuAnchor.lead.id) === leadKey) {
                                  setMenuAnchor(null);
                                } else {
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  setMenuAnchor({
                                    lead,
                                    rect: {
                                      top: rect.top,
                                      bottom: rect.bottom,
                                      right: window.innerWidth - rect.right,
                                    },
                                  });
                                }
                              }}
                            >
                              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                                <circle cx="12" cy="12" r="2" />
                                <circle cx="19" cy="12" r="2" />
                                <circle cx="5" cy="12" r="2" />
                              </svg>
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {data && data.meta.total > data.meta.limit && (
            <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 dark:border-slate-800">
              <div className="text-sm text-slate-500">
                Showing {((page - 1) * data.meta.limit) + 1} to {Math.min(page * data.meta.limit, data.meta.total)} of {data.meta.total} results
              </div>
              <div className="flex gap-2">
                <Button 
                  variant="secondary" 
                  disabled={page === 1} 
                  onClick={() => setPage(p => p - 1)}
                >
                  Previous
                </Button>
                <Button 
                  variant="secondary" 
                  disabled={page * data.meta.limit >= data.meta.total} 
                  onClick={() => setPage(p => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Log Action Modal */}
      <LogCallModal
        open={logModalOpen}
        onClose={() => setLogModalOpen(false)}
        onSubmit={submitLogFollowUp}
        contacts={
          (() => {
            const targetLead = data?.data?.find((l) => (l._id || l.id) === logTargetId);
            if (!targetLead) return [];
            return [
              {
                name: targetLead.contactPerson,
                role: 'Primary Contact',
                designation: targetLead.designation,
                phone: targetLead.mobile,
              },
              ...(targetLead.secondaryContactPerson
                ? [
                    {
                      name: targetLead.secondaryContactPerson,
                      role: 'Secondary Contact',
                      designation: targetLead.secondaryDesignation,
                      phone: targetLead.secondaryMobile,
                    },
                  ]
                : []),
            ];
          })()
        }
        leadDefaults={
          (() => {
            const targetLead = data?.data?.find((l) => (l._id || l.id) === logTargetId);
            if (!targetLead) return undefined;
            return {
              budget: targetLead.qualification?.budget,
              companyAddress: targetLead.companyAddress,
              companyLocation: targetLead.companyLocation,
              email: targetLead.email,
              secondaryContactPerson: targetLead.secondaryContactPerson,
              secondaryDesignation: targetLead.secondaryDesignation,
              secondaryMobile: targetLead.secondaryMobile,
            };
          })()
        }
      />

      {/* Quick Log Action Modal */}
      <QuickLogActionModal
        open={quickLogModalOpen}
        onClose={() => setQuickLogModalOpen(false)}
        onSuccess={async () => {
          showToast('Action record saved successfully!', 'success');
          await mutate();
        }}
      />

      {/* Reject Lead Modal */}
      <Modal
        open={rejectModalOpen}
        onClose={() => setRejectModalOpen(false)}
        title="Reject Lead / Mark as Junk"
      >
        <div className="space-y-4 pt-2">
          <p className="text-xs text-slate-600 dark:text-slate-300">
            This inquiry will be removed from the active Unclaimed pool and moved to the <strong>Rejected Leads</strong> tab.
          </p>

          <SelectField
            label="Rejection Reason *"
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            options={[
              { value: 'Client Not Genuine / Fake Inquiry', label: 'Client Not Genuine / Fake Inquiry' },
              { value: 'Spam / Bot / Fake Number', label: 'Spam / Bot / Fake Number' },
              { value: 'Wrong Contact Details / Person Not Available', label: 'Wrong Contact Details / Person Not Available' },
              { value: 'Competitor / Rate Checking', label: 'Competitor / Rate Checking' },
              { value: 'Job / Career Inquiry', label: 'Job / Career Inquiry (Looking for job/resumé)' },
              { value: 'Irrelevant Service (Not OOH / Billboard)', label: 'Irrelevant Service (e.g. Visiting card/pamphlet printing)' },
              { value: 'Budget Too Low / Student Inquiry', label: 'Budget Too Low / Student Inquiry' },
              { value: 'Duplicate / Accidental Submission', label: 'Duplicate / Accidental Submission' },
              { value: 'Other', label: 'Other (Specify reason below)' },
            ]}
          />

          {rejectReason === 'Other' && (
            <TextAreaField
              label="Specify Reason"
              placeholder="Describe why this lead is being rejected..."
              value={rejectCustomNote}
              onChange={(e) => setRejectCustomNote(e.target.value)}
              rows={2}
            />
          )}

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <Button variant="secondary" onClick={() => setRejectModalOpen(false)}>
              Cancel
            </Button>
            <Button
              isLoading={isRejecting}
              className="bg-[#8B2424] hover:bg-[#6E1D1D] text-white shadow-xs"
              onClick={handleConfirmReject}
            >
              Confirm Reject
            </Button>
          </div>
        </div>
      </Modal>

      {/* Mark as Contacted (outcome + optional remark) Modal */}
      <Modal
        open={Boolean(contactTargetLead)}
        onClose={() => setContactTargetLead(null)}
        title="Mark as Contacted"
      >
        {contactTargetLead && (
          <div className="space-y-4 pt-2">
            <p className="text-xs text-slate-600 dark:text-slate-300">
              <strong>{contactTargetLead.companyName}</strong>
              {contactTargetLead.contactPerson ? ` · ${contactTargetLead.contactPerson}` : ''}
              {contactTargetLead.mobile ? ` · ${contactTargetLead.mobile}` : ''}
            </p>

            <div>
              <span className="mb-2 block text-sm font-medium text-slate-700 dark:text-slate-300">
                Outcome <span className="text-[#8B2424]">*</span>
              </span>
              <div className="grid grid-cols-2 gap-2">
                {CONTACT_OUTCOMES.map((o) => {
                  const selected = contactOutcomeChoice === o;
                  return (
                    <button
                      key={o}
                      type="button"
                      onClick={() => setContactOutcomeChoice(o)}
                      className={`flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                        selected
                          ? `${CONTACT_OUTCOME_STYLES[o]} ring-2 ring-offset-1 ring-[#8B2424]/40`
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      {selected && <Check className="w-3.5 h-3.5" />}
                      {o}
                    </button>
                  );
                })}
              </div>
            </div>

            <TextAreaField
              label="Remark (optional)"
              placeholder="Add a note about this call..."
              value={contactRemarkText}
              onChange={(e) => setContactRemarkText(e.target.value)}
              rows={3}
            />

            <div className="flex justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
              <Button variant="secondary" onClick={() => setContactTargetLead(null)}>
                Cancel
              </Button>
              <Button
                isLoading={isSavingContact}
                disabled={!contactOutcomeChoice}
                className="bg-[#8B2424] hover:bg-[#6E1D1D] text-white shadow-xs"
                onClick={handleConfirmContact}
              >
                Save
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Release Lead Back to Unclaimed Pool Modal */}
      <Modal
        open={releaseModalOpen}
        onClose={() => setReleaseModalOpen(false)}
        title="Release Lead Back to Unclaimed Pool"
      >
        <div className="space-y-4 pt-2">
          <p className="text-xs text-slate-600 dark:text-slate-300">
            This will remove ownership from your account and return this lead to the live <strong>Unclaimed</strong> pool so another agent or manager can claim it.
          </p>

          <SelectField
            label="Reason for Releasing *"
            value={releaseReason}
            onChange={(e) => setReleaseReason(e.target.value)}
            options={[
              { value: 'Client Inactive / Unreachable after multiple attempts', label: 'Client Inactive / Unreachable after multiple attempts' },
              { value: 'Client requested different location / language / city', label: 'Client requested different location / language / city' },
              { value: 'Requires Senior Agent / Specialized Pitch', label: 'Requires Senior Agent / Specialized Pitch' },
              { value: 'Releasing due to current workload / bandwidth', label: 'Releasing due to current workload / bandwidth' },
              { value: 'Other', label: 'Other (Specify reason below)' },
            ]}
          />

          {releaseReason === 'Other' && (
            <TextAreaField
              label="Specify Reason"
              placeholder="Explain why you are releasing this lead back to the pool..."
              value={releaseCustomNote}
              onChange={(e) => setReleaseCustomNote(e.target.value)}
              rows={2}
            />
          )}

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <Button variant="secondary" onClick={() => setReleaseModalOpen(false)}>
              Cancel
            </Button>
            <Button
              isLoading={isReleasing}
              className="bg-amber-600 hover:bg-amber-700 text-white"
              onClick={handleConfirmRelease}
            >
              Confirm Release to Pool
            </Button>
          </div>
        </div>
      </Modal>

      {/* Review & Confirm Claim Lead Modal */}
      <Modal
        open={Boolean(claimReviewLead)}
        onClose={() => setClaimReviewLead(null)}
        title="Review Lead Before Claiming"
      >
        {claimReviewLead && (
          <div className="space-y-4 pt-2">
            <div className="rounded-lg bg-amber-50 dark:bg-amber-950/40 p-3 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
              <Clock className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              <span>
                <strong>SLA Notice:</strong> Claiming this lead assigns ownership to you and activates your <strong>24-Hour First Response SLA</strong> timer.
              </span>
            </div>

            {/* Profile Overview */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 bg-slate-50/50 dark:bg-slate-900/40">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-base font-bold text-slate-900 dark:text-white">
                    {claimReviewLead.companyName}
                  </h4>
                  <p className="text-xs text-slate-500">Contact: {claimReviewLead.contactPerson}</p>
                </div>
                <span className="inline-flex items-center rounded-full border border-slate-300 px-2.5 py-0.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300">
                  {claimReviewLead.source}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                  <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="font-semibold">{claimReviewLead.mobile || 'No Mobile'}</span>
                </div>
                <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                  <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>{claimReviewLead.email || <span className="text-amber-600 italic">Email not provided</span>}</span>
                </div>
                <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                  <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>{claimReviewLead.city || <span className="text-amber-600 italic">City not specified</span>}</span>
                </div>
                <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                  <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>Budget: {claimReviewLead.qualification?.budget ? `₹${(claimReviewLead.qualification.budget / 100).toLocaleString('en-IN')}` : <span className="text-slate-400 italic">Unspecified</span>}</span>
                </div>
              </div>
            </div>

            {/* Inbound Query Message */}
            {Boolean(claimReviewLead.qualification?.notes || (claimReviewLead.rawPayload as Record<string, string> | undefined)?.comments || (claimReviewLead.rawPayload as Record<string, string> | undefined)?.text || (claimReviewLead.rawPayload as Record<string, string> | undefined)?.message) && (
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 bg-white dark:bg-slate-900 text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">Inbound Query / Message:</span>
                <div className="max-h-32 overflow-y-auto pr-1.5 text-slate-600 dark:text-slate-400">
                  <p className="italic whitespace-pre-line text-[11px] leading-relaxed">
                    &ldquo;{String(claimReviewLead.qualification?.notes || (claimReviewLead.rawPayload as Record<string, string> | undefined)?.comments || (claimReviewLead.rawPayload as Record<string, string> | undefined)?.text || (claimReviewLead.rawPayload as Record<string, string> | undefined)?.message || '')}&rdquo;
                  </p>
                </div>
              </div>
            )}

            {/* Information Checklist */}
            <div className="text-xs space-y-1.5 bg-slate-100 dark:bg-slate-800/60 p-3 rounded-lg">
              <span className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">Information Checklist:</span>
              <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>Mobile number available ({claimReviewLead.mobile})</span>
              </div>
              {claimReviewLead.city ? (
                <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>City identified: {claimReviewLead.city}</span>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 text-amber-600 dark:text-amber-400">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>City not mentioned in initial inquiry</span>
                </div>
              )}
              {claimReviewLead.email ? (
                <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Email provided: {claimReviewLead.email}</span>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 text-slate-500">
                  <Info className="w-3.5 h-3.5 shrink-0" />
                  <span>Email not provided (collect during first call)</span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-slate-800 flex-wrap gap-2">
              <Button
                variant="ghost"
                className="text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs"
                onClick={() => {
                  const targetId = claimReviewLead._id || claimReviewLead.id;
                  setClaimReviewLead(null);
                  openRejectModal(targetId);
                }}
              >
                Reject as Junk / Spam
              </Button>
              <div className="flex items-center gap-2">
                <Button variant="secondary" onClick={() => setClaimReviewLead(null)}>
                  Cancel
                </Button>
                <Button
                  isLoading={isClaiming}
                  className="bg-[#8B2424] hover:bg-[#6E1D1D] text-white text-xs font-semibold"
                  onClick={async () => {
                    const targetId = claimReviewLead._id || claimReviewLead.id;
                    setIsClaiming(true);
                    try {
                      await handleClaim(targetId);
                      setClaimReviewLead(null);
                    } finally {
                      setIsClaiming(false);
                    }
                  }}
                >
                  Confirm & Claim Lead
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Edit Lead Modal */}
      <EditLeadModal
        isOpen={Boolean(editTargetLead)}
        lead={editTargetLead}
        onClose={() => setEditTargetLead(null)}
        onSuccess={async () => {
          showToast('Lead updated successfully', 'success');
          await mutate();
        }}
      />

      {/* Floating 3-Dots Portal Menu */}
      {mounted && menuAnchor && typeof document !== 'undefined' && createPortal(
        (() => {
          const lead = menuAnchor.lead;
          const spaceBelow = window.innerHeight - menuAnchor.rect.bottom;
          const openUpward = spaceBelow < 210;

          return (
            <div
              style={{
                position: 'fixed',
                ...(openUpward
                  ? { bottom: `${window.innerHeight - menuAnchor.rect.top + 6}px` }
                  : { top: `${menuAnchor.rect.bottom + 6}px` }),
                right: `${Math.max(12, menuAnchor.rect.right)}px`,
                zIndex: 9999,
              }}
              className="w-48 rounded-xl border border-slate-200 bg-white py-1.5 shadow-xl dark:border-slate-800 dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 animate-in fade-in-0 zoom-in-95 duration-100"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="py-1">
                <button
                  type="button"
                  className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors text-left font-medium"
                  onClick={() => {
                    const target = lead;
                    setMenuAnchor(null);
                    setEditTargetLead(target);
                  }}
                >
                  <Pencil className="w-3.5 h-3.5 text-slate-500" />
                  <span>Edit Lead Details</span>
                </button>
              </div>

              {(lead.status === 'New' || lead.status === 'Contacted') && (
                <div className="py-1">
                  <button
                    type="button"
                    className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors text-left font-medium"
                    onClick={() => {
                      const target = lead;
                      setMenuAnchor(null);
                      openContactModal(target);
                    }}
                  >
                    <Phone className="w-3.5 h-3.5 text-blue-600" />
                    <span>Contacted</span>
                  </button>
                </div>
              )}

              {Boolean(lead.assignedTo || lead.claimedBy) && lead.status !== 'Won' && lead.status !== 'Lost' && (
                <div className="py-1">
                  <button
                    type="button"
                    className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 transition-colors text-left font-medium"
                    onClick={() => {
                      const id = lead._id || lead.id;
                      setMenuAnchor(null);
                      openReleaseModal(id);
                    }}
                  >
                    <RotateCw className="w-3.5 h-3.5 text-amber-600" />
                    <span>Release to Pool</span>
                  </button>
                </div>
              )}

              {lead.status !== 'Won' && lead.status !== 'Lost' && (
                <div className="py-1">
                  <button
                    type="button"
                    className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors text-left font-medium"
                    onClick={() => {
                      const id = lead._id || lead.id;
                      setMenuAnchor(null);
                      openRejectModal(id);
                    }}
                  >
                    <XCircle className="w-3.5 h-3.5 text-rose-600" />
                    <span>Reject (Junk/Fake)</span>
                  </button>
                </div>
              )}
            </div>
          );
        })(),
        document.body
      )}

      {/* Toasts */}
      <div className="fixed right-6 bottom-6 flex flex-col gap-2">
        {toastList.map((t) => (
          <div key={t.id} className={`rounded px-3 py-2 text-sm ${t.type === 'success' ? 'bg-emerald-600 text-white' : 'bg-red-600 text-white'}`}>
            {t.message}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function LeadsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-48 items-center justify-center">
          <Spinner label="Loading Leads..." />
        </div>
      }
    >
      <LeadsContent />
    </Suspense>
  );
}
