/**
 * Forgiving lead search.
 *
 * 1. Strict pass (MongoDB regex): the query is split into words and every word must
 *    appear in some field (any order). Spaces are ignored inside a word match, so
 *    "mediaoctus" finds "Media Octus" and "Med ia  Octus" still finds it too. Digits
 *    match phone numbers whatever separators are stored ("98260 12345").
 * 2. Fuzzy pass (in memory, only when the strict pass finds nothing): each word may be
 *    misspelt by 1–3 letters (by its length), including swapped letters, and may be
 *    the start of a longer word ("sharm" → "Sharma").
 */

/** Fields searched, in order of importance (earlier = higher score on ties). */
export const LEAD_SEARCH_FIELDS = [
  'companyName',
  'contactPerson',
  'mobile',
  'email',
  'city',
  'secondaryContactPerson',
  'secondaryMobile',
  'companyLocation',
] as const;

const MAX_QUERY_LENGTH = 100;
const MAX_TOKENS = 6;

function escapeRegexChar(ch: string): string {
  return /[-[\]{}()*+?.,\\^$|#]/.test(ch) ? `\\${ch}` : ch;
}

/** Lowercased, trimmed, inner spaces collapsed, length-capped. */
export function normalizeSearch(raw: string): string {
  return (raw || '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, MAX_QUERY_LENGTH);
}

/** Words of the query (at most MAX_TOKENS). */
export function searchTokens(raw: string): string[] {
  const words = normalizeSearch(raw)
    .split(' ')
    // Stray punctuation on its own ("-", ",") is not a word to look for.
    .filter((w) => /[\p{L}\p{N}]/u.test(w));
  return words.slice(0, MAX_TOKENS);
}

/** Regex source matching the text with any whitespace between its characters. */
function spaceTolerantPattern(text: string): string {
  return [...text.replace(/\s+/g, '')].map(escapeRegexChar).join('\\s*');
}

/** Regex source matching the digits with any non-digits (spaces, dashes) between. */
function digitPattern(digits: string): string {
  return [...digits].join('\\D*');
}

function wordCondition(token: string): Record<string, any> {
  const textRe = { $regex: spaceTolerantPattern(token), $options: 'i' };
  const or: Record<string, any>[] = LEAD_SEARCH_FIELDS.map((f) => ({ [f]: textRe }));
  const digits = token.replace(/\D/g, '');
  // A phone typed with spaces or dashes, or stored that way.
  if (digits.length >= 3 && digits.length >= token.replace(/[\s+\-()]/g, '').length) {
    const phoneRe = { $regex: digitPattern(digits) };
    or.push({ mobile: phoneRe }, { secondaryMobile: phoneRe });
  }
  return { $or: or };
}

/**
 * Mongo condition for the strict pass, or null for an empty query. Matches when
 * every word is found, or when the whole query (spaces dropped) is found.
 */
export function buildLeadSearchCondition(raw: string): Record<string, any> | null {
  const tokens = searchTokens(raw);
  if (tokens.length === 0) return null;
  const byWords = tokens.length === 1 ? wordCondition(tokens[0]) : { $and: tokens.map(wordCondition) };
  if (tokens.length === 1) return byWords;
  // "Med ia Octus": as words it fails ("med", "ia"), as one run it finds "Media Octus".
  return { $or: [byWords, wordCondition(tokens.join(''))] };
}

/* ------------------------------- fuzzy pass ------------------------------ */

/** Optimal-string-alignment distance (Levenshtein + adjacent swaps), capped. */
export function editDistance(a: string, b: string, max: number): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const rows = a.length + 1;
  const cols = b.length + 1;
  let prevPrev: number[] = new Array(cols).fill(0);
  let prev: number[] = Array.from({ length: cols }, (_, j) => j);
  for (let i = 1; i < rows; i++) {
    const cur: number[] = new Array(cols).fill(0);
    cur[0] = i;
    let rowMin = cur[0];
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        v = Math.min(v, prevPrev[j - 2] + 1);
      }
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prevPrev = prev;
    prev = cur;
  }
  return prev[cols - 1];
}

/** Typos allowed in a word of this length. */
function allowedTypos(length: number): number {
  if (length <= 2) return 0;
  if (length <= 4) return 1;
  if (length <= 8) return 2;
  return 3;
}

interface PreparedField {
  /** Lowercased with all whitespace removed. */
  compact: string;
  /** Lowercased words. */
  words: string[];
  /** Digits only (for phone numbers). */
  digits: string;
}

function prepareField(value: unknown): PreparedField | null {
  if (value === null || value === undefined) return null;
  const text = String(value).toLowerCase();
  if (!text.trim()) return null;
  return {
    compact: text.replace(/\s+/g, ''),
    words: text.split(/[^\p{L}\p{N}]+/u).filter(Boolean),
    digits: text.replace(/\D/g, ''),
  };
}

/** 0..1 — how well one query word matches one field (0 = no match). */
function tokenFieldScore(token: string, field: PreparedField): number {
  const compactToken = token.replace(/\s+/g, '');
  if (field.compact.includes(compactToken)) return 1;

  const digits = token.replace(/\D/g, '');
  if (digits.length >= 3 && digits.length === compactToken.replace(/[+\-()]/g, '').length) {
    return field.digits.includes(digits) ? 1 : 0;
  }

  const max = allowedTypos(compactToken.length);
  if (max === 0) return 0;

  let best = 0;
  const candidates = new Set<string>(field.words);
  // Words run together in the field ("mediaoctus" stored as "Media Octus").
  for (let i = 0; i + 1 < field.words.length; i++) {
    candidates.add(field.words[i] + field.words[i + 1]);
  }
  for (const word of candidates) {
    // Whole word, or the start of a longer word (the user is still typing).
    const forms = word.length > compactToken.length
      ? [word, word.slice(0, compactToken.length), word.slice(0, compactToken.length + 1)]
      : [word];
    for (const form of forms) {
      const d = editDistance(compactToken, form, max);
      if (d <= max) {
        const score = 1 - d / Math.max(compactToken.length, form.length) - (form === word ? 0 : 0.05);
        if (score > best) best = score;
      }
    }
    if (best >= 0.95) break;
  }
  return best;
}

/**
 * 0 when the record does not match, else a relevance score (higher = better).
 * Every query word must match some field.
 */
export function fuzzyLeadScore(record: Record<string, unknown>, raw: string): number {
  const tokens = searchTokens(raw);
  if (tokens.length === 0) return 0;

  const fields = LEAD_SEARCH_FIELDS
    .map((f, i) => ({ weight: 1 - i * 0.03, prepared: prepareField(record[f]) }))
    .filter((f): f is { weight: number; prepared: PreparedField } => f.prepared !== null);
  if (fields.length === 0) return 0;

  const scoreWith = (words: string[]): number => {
    let total = 0;
    for (const token of words) {
      let best = 0;
      for (const f of fields) {
        const s = tokenFieldScore(token, f.prepared) * f.weight;
        if (s > best) best = s;
      }
      if (best === 0) return 0;
      total += best;
    }
    return total / words.length;
  };

  // Also try the query as one run of letters, for spaces typed in the wrong place.
  const asWords = scoreWith(tokens);
  const asRun = tokens.length > 1 ? scoreWith([tokens.join('')]) : 0;
  return Math.max(asWords, asRun);
}
