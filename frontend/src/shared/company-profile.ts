'use client';

import { useEffect, useState } from 'react';

import { api } from './api/client';
import { COMPANY } from './company';

/** Company offices (Settings → Company settings). The default office is printed on documents. */
export interface Office {
  id: string;
  label: string;
  address: string;
  addressLines: string[];
  isDefault: boolean;
}

/** Company identity (Settings → Company settings). Empty strings until an admin saves them. */
export interface CompanyDetails {
  legalName: string;
  email: string;
  phone: string;
  gstin: string;
  pan: string;
  website: string;
}

export interface CompanyProfile {
  name: string;
  offices: Office[];
  defaultOffice: Office;
  configured: boolean;
  details: CompanyDetails;
  updatedByName: string | null;
  updatedAt: string | null;
}

/** The company's own bank account + UPI QR. Readable with finance.bank_details; admin edits. */
export interface CompanyBank {
  bankName: string;
  accountHolder: string;
  accountNumber: string;
  ifsc: string;
  branch: string;
  upiId: string;
  /** Data URL of the UPI QR image, or null. */
  upiQrImage: string | null;
  updatedByName?: string | null;
  updatedAt?: string | null;
}

/** What invoices / proformas / quotations print: the company bank + UPI QR, or null if admin hasn't set one. */
export type DocumentBank = Omit<CompanyBank, 'updatedByName' | 'updatedAt'>;

let documentBankCache: Promise<DocumentBank | null> | null = null;

/** The admin-set bank + QR for documents (cached). undefined while loading, null when not set. */
export function useDocumentBank(): DocumentBank | null | undefined {
  const [bank, setBank] = useState<DocumentBank | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    documentBankCache ??= api
      .get<{ bank: DocumentBank | null }>('/api/settings/company/document-bank')
      .then((r) => r.bank)
      .catch(() => {
        documentBankCache = null;
        return null;
      });
    documentBankCache.then((b) => {
      if (!cancelled) setBank(b);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return bank;
}

export const companyBankApi = {
  get: async () => (await api.get<{ bank: CompanyBank }>('/api/settings/company/bank')).bank,
  /** Admin only. upiQrImage: null removes it. */
  update: async (bank: Omit<CompanyBank, 'updatedByName' | 'updatedAt'>) => {
    documentBankCache = null;
    return (await api.put<{ bank: CompanyBank }>('/api/settings/company/bank', bank)).bank;
  },
};

export const companyProfileApi = {
  get: async () => (await api.get<{ company: CompanyProfile }>('/api/settings/company')).company,
  /** Admin only — replaces the whole office list. */
  update: async (offices: Array<Pick<Office, 'label' | 'address' | 'isDefault'>>) =>
    (await api.put<{ company: CompanyProfile }>('/api/settings/company', { offices })).company,
  /** Admin only — email, GSTIN, PAN… */
  updateDetails: async (details: CompanyDetails) =>
    (await api.put<{ company: CompanyProfile }>('/api/settings/company/details', details)).company,
};

let cache: Promise<CompanyProfile | null> | null = null;

export function invalidateCompanyProfile() {
  cache = null;
}

/** The saved company profile (cached for the session); null if it can't be loaded. */
export function loadCompanyProfile(): Promise<CompanyProfile | null> {
  cache ??= companyProfileApi.get().catch(() => null);
  return cache;
}

/**
 * Address lines of the default office, for printing on documents.
 * Starts with the built-in address and switches once the saved one loads.
 */
export function useCompanyAddressLines(): string[] {
  const [lines, setLines] = useState<string[]>([...COMPANY.addressLines]);
  useEffect(() => {
    let cancelled = false;
    cache ??= companyProfileApi.get().catch(() => null);
    cache.then((p) => {
      if (!cancelled && p?.defaultOffice.addressLines.length) setLines(p.defaultOffice.addressLines);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return lines;
}
