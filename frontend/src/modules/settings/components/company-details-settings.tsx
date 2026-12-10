'use client';

import { useEffect, useState } from 'react';
import { Building2 } from 'lucide-react';

import { toErrorMessage } from '@/shared/api/errors';
import {
  companyProfileApi,
  invalidateCompanyProfile,
  type CompanyDetails,
  type CompanyProfile,
} from '@/shared/company-profile';
import { Alert, Button, Card, Spinner } from '@/shared/ui';

const EMPTY: CompanyDetails = { legalName: '', email: '', phone: '', gstin: '', pan: '', website: '' };

const FIELDS: Array<{ key: keyof CompanyDetails; label: string; placeholder: string; mono?: boolean; upper?: boolean }> = [
  { key: 'legalName', label: 'Registered / legal name', placeholder: 'e.g. Media Octus Pvt. Ltd.' },
  { key: 'email', label: 'Email', placeholder: 'accounts@company.com' },
  { key: 'phone', label: 'Phone', placeholder: '+91 98xxxxxxx' },
  { key: 'gstin', label: 'GSTIN', placeholder: '23ABCDE1234F1Z5', mono: true, upper: true },
  { key: 'pan', label: 'PAN', placeholder: 'ABCDE1234F', mono: true, upper: true },
  { key: 'website', label: 'Website', placeholder: 'www.company.com' },
];

/**
 * Company settings → Company details (Admin only).
 * Shown read-only as "Bill From" on purchase orders; Finance can't change it there.
 */
export function CompanyDetailsSettings() {
  const [saved, setSaved] = useState<CompanyProfile | null>(null);
  const [form, setForm] = useState<CompanyDetails>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = (p: CompanyProfile) => {
    setSaved(p);
    setForm({ ...EMPTY, ...(p.details ?? {}) });
  };

  useEffect(() => {
    companyProfileApi
      .get()
      .then(load)
      .catch((err) => setError(toErrorMessage(err)));
  }, []);

  if (!saved && !error) {
    return (
      <div className="flex justify-center py-10">
        <Spinner />
      </div>
    );
  }

  const dirty = JSON.stringify({ ...EMPTY, ...(saved?.details ?? {}) }) !== JSON.stringify(form);

  const save = async () => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const trimmed = Object.fromEntries(
        Object.entries(form).map(([k, v]) => [k, String(v).trim()]),
      ) as unknown as CompanyDetails;
      load(await companyProfileApi.updateDetails(trimmed));
      invalidateCompanyProfile();
      setNotice('Saved. New purchase orders will use these details.');
    } catch (err) {
      setError(toErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section id="details" className="space-y-4 scroll-mt-24">
      <div>
        <h2 className="text-lg font-semibold text-slate-800">Company details</h2>
        <p className="text-sm text-slate-500">
          Email, GSTIN and PAN printed as <span className="font-semibold">Bill From</span> on purchase orders. Finance
          sees these read-only.
        </p>
      </div>

      {error && <Alert tone="error">{error}</Alert>}
      {notice && <Alert tone="success">{notice}</Alert>}

      <Card className="p-4">
        <div className="flex items-start gap-4">
          <div className="w-10 h-10 rounded-xl bg-[#F8E6E6] text-[#6E1D1D] flex items-center justify-center shrink-0">
            <Building2 className="h-5 w-5" />
          </div>
          <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3">
            {FIELDS.map((f) => (
              <label key={f.key} className="block">
                <span className="block text-xs font-semibold text-slate-600 mb-1">{f.label}</span>
                <input
                  value={form[f.key]}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, [f.key]: f.upper ? e.target.value.toUpperCase() : e.target.value }))
                  }
                  placeholder={f.placeholder}
                  className={`w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-800 ${
                    f.mono ? 'font-mono' : ''
                  }`}
                />
              </label>
            ))}
          </div>
        </div>
      </Card>

      <div className="flex justify-end">
        <Button onClick={save} isLoading={saving} disabled={!dirty}>
          Save details
        </Button>
      </div>
    </section>
  );
}
