import { COMPANY } from './company.js';

/**
 * GST state codes — the first two digits of a GSTIN.
 * Same table as frontend/src/shared/company.ts (keep in sync).
 */
export const GST_STATES: Record<string, string> = {
  '01': 'Jammu & Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand',
  '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim',
  '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya',
  '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh',
  '24': 'Gujarat', '26': 'Dadra & Nagar Haveli and Daman & Diu', '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa',
  '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry', '35': 'Andaman & Nicobar Islands',
  '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh',
};

export interface GstState {
  code: string;
  name: string;
}

/** "23ABCDE1234F1Z5" → { code: '23', name: 'Madhya Pradesh' }. */
export function stateFromGstin(gstin?: string | null): GstState | null {
  const code = gstin?.trim().slice(0, 2);
  return code && GST_STATES[code] ? { code, name: GST_STATES[code] } : null;
}

/** "Madhya Pradesh (23)", "23-Madhya Pradesh", "23" or "Madhya Pradesh" → the state. */
export function stateFromText(text?: string | null): GstState | null {
  const t = text?.trim();
  if (!t) return null;
  const code = /\b(\d{2})\b/.exec(t)?.[1];
  if (code && GST_STATES[code]) return { code, name: GST_STATES[code] };
  const lower = t.toLowerCase();
  const hit = Object.entries(GST_STATES).find(([, name]) => lower.includes(name.toLowerCase()));
  return hit ? { code: hit[0], name: hit[1] } : null;
}

/** The company's own state (Madhya Pradesh, 23). */
export function companyState(): GstState {
  return stateFromText(COMPANY.defaultPlaceOfSupply) ?? { code: '23', name: 'Madhya Pradesh' };
}
