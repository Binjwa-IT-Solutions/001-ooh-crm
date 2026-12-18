import mongoose from 'mongoose';
import { PaymentOut } from '../finance/models/paymentOut.model.js';

/**
 * Shared rules for the Compliance pages (Audit → Campaign Compliance Checks and
 * Exceptions), so both read the same data the same way.
 *
 * Units: campaign / invoice / quotation money is PAISE; purchase-order money is RUPEES;
 * vendor payments (PaymentOut) are PAISE.
 */

/* ------------------------------------------------------------- Campaign status */

const FINISHED = new Set(['completed', 'complete', 'campaign end']);
const CLOSED = new Set(['cancelled', 'rejected']);

/** Campaign ran to the end (Completed / Complete / Campaign End). */
export function isCampaignFinished(status?: string): boolean {
  return FINISHED.has(String(status || '').trim().toLowerCase());
}

/** Campaign was stopped (Cancelled / Rejected). */
export function isCampaignClosed(status?: string): boolean {
  return CLOSED.has(String(status || '').trim().toLowerCase());
}

export function isCampaignDraft(status?: string): boolean {
  return String(status || '').trim().toLowerCase() === 'draft';
}

/** Campaigns the compliance checks run on: anything approved or later, not draft / stopped. */
export const AUDITABLE_CAMPAIGN_STATUSES = [
  'Approved',
  'InProgress',
  'In Progress',
  'Campaign Live',
  'Campaign End',
  'Completed',
  'Complete',
];

/* --------------------------------------------------------------- Money helpers */

export function rupeesFromPaise(paise: number): number {
  return Math.round(paise || 0) / 100;
}

export function formatRupees(rupees: number): string {
  return `₹${(Math.round((rupees || 0) * 100) / 100).toLocaleString('en-IN')}`;
}

/** Vendor payments recorded against each PO / Purchase Invoice, in rupees. */
export async function vendorPaidByPo(poIds: unknown[]): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (!poIds.length) return map;
  const sums = await PaymentOut.aggregate<{ _id: mongoose.Types.ObjectId; paise: number }>([
    { $match: { poId: { $in: poIds }, deletedAt: null } },
    { $group: { _id: '$poId', paise: { $sum: '$amount' } } },
  ]);
  for (const s of sums) map.set(String(s._id), rupeesFromPaise(s.paise));
  return map;
}

/* ------------------------------------------------------------ Proof location */

/**
 * Proofs saved before 2026-12-18 got these coordinates (Indore) whenever the upload had
 * no GPS (manual office uploads). They are not a real location.
 */
const LEGACY_FALLBACK_GPS = { lat: 22.7196, lng: 75.8577 };

/** Above this the phone itself could not place the photo reliably. */
export const MAX_GPS_ACCURACY_METERS = 500;

/** Common alternate spellings, so "Bangalore" matches a "Bengaluru" campaign. */
const CITY_ALIASES: string[][] = [
  ['bengaluru', 'bangalore'],
  ['gurugram', 'gurgaon'],
  ['mumbai', 'bombay'],
  ['kolkata', 'calcutta'],
  ['chennai', 'madras'],
  ['prayagraj', 'allahabad'],
  ['vadodara', 'baroda'],
  ['puducherry', 'pondicherry'],
  ['thiruvananthapuram', 'trivandrum'],
  ['kochi', 'cochin'],
  ['mysuru', 'mysore'],
  ['mangaluru', 'mangalore'],
  ['varanasi', 'banaras', 'benares'],
  ['delhi', 'new delhi'],
  ['belagavi', 'belgaum'],
  ['hubballi', 'hubli'],
  ['kalaburagi', 'gulbarga'],
];

function cityVariants(city: string): string[] {
  const c = city.trim().toLowerCase();
  const group = CITY_ALIASES.find((g) => g.includes(c));
  return group ?? [c];
}

/** "Indore, Bhopal" / "Indore & Bhopal" / "Indore / Bhopal" → each city. */
function splitCities(cityField: string): string[] {
  return cityField
    .split(/,|\/|&|\band\b/i)
    .map((s) => s.trim())
    .filter((s) => s.length >= 3);
}

export interface ProofLike {
  gps?: { lat?: number; lng?: number } | null;
  gpsAccuracy?: number | null;
  locationName?: string | null;
}

export type ProofLocationProblem =
  | { kind: 'no_gps'; message: string }
  | { kind: 'imprecise'; message: string }
  | { kind: 'city_mismatch'; message: string };

export function hasRealGps(proof: ProofLike): boolean {
  const lat = proof.gps?.lat;
  const lng = proof.gps?.lng;
  if (typeof lat !== 'number' || typeof lng !== 'number') return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat === 0 && lng === 0) return false;
  const isLegacyFallback =
    Math.abs(lat - LEGACY_FALLBACK_GPS.lat) < 1e-6 && Math.abs(lng - LEGACY_FALLBACK_GPS.lng) < 1e-6;
  return !isLegacyFallback;
}

/**
 * Why a proof photo's location can't be trusted, or null when it looks fine.
 *
 * There are no stored coordinates for the booked sites, so the photo can't be
 * measured against the site itself. What can be checked:
 *  - the photo has a real GPS fix at all,
 *  - the phone's reported accuracy is good enough to mean anything,
 *  - the place the photo was taken (reverse-geocoded when uploaded) is in the campaign's city.
 */
export function assessProofLocation(proof: ProofLike, campaignCity?: string | null): ProofLocationProblem | null {
  if (!hasRealGps(proof)) {
    return {
      kind: 'no_gps',
      message: 'Uploaded without a GPS location, so where the photo was taken cannot be verified.',
    };
  }

  const accuracy = Number(proof.gpsAccuracy);
  if (Number.isFinite(accuracy) && accuracy > MAX_GPS_ACCURACY_METERS) {
    return {
      kind: 'imprecise',
      message: `Phone location was only accurate to about ${Math.round(accuracy).toLocaleString('en-IN')} m, too rough to confirm the site.`,
    };
  }

  const place = String(proof.locationName || '').trim();
  const cities = campaignCity ? splitCities(campaignCity) : [];
  // No place name, or only raw coordinates (geocoding failed): nothing to compare.
  const placeIsCoordinates = /^-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?$/.test(place);
  if (place && place !== '-' && !placeIsCoordinates && cities.length) {
    const placeLower = place.toLowerCase();
    const matches = cities.some((city) => cityVariants(city).some((v) => placeLower.includes(v)));
    if (!matches) {
      return {
        kind: 'city_mismatch',
        message: `Photo was taken at "${place}", which is not in the campaign city (${campaignCity}).`,
      };
    }
  }

  return null;
}
