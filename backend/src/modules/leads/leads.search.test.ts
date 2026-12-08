import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildLeadSearchCondition,
  editDistance,
  fuzzyLeadScore,
  normalizeSearch,
  searchTokens,
} from './leads.search.js';

const lead = {
  companyName: 'Media Octus Private Limited',
  contactPerson: 'Rahul Sharma',
  mobile: '98260 12345',
  email: 'rahul@mediaoctus.com',
  city: 'Indore',
};

/** Runs a strict-pass condition against one record, the way MongoDB would. */
function matches(cond: any, record: Record<string, any>): boolean {
  if (cond.$and) return cond.$and.every((c: any) => matches(c, record));
  if (cond.$or) return cond.$or.some((c: any) => matches(c, record));
  const [field, spec] = Object.entries(cond)[0] as [string, any];
  const value = record[field];
  if (value === undefined || value === null) return false;
  return new RegExp(spec.$regex, spec.$options).test(String(value));
}

test('normalizes random spaces and case', () => {
  assert.equal(normalizeSearch('   Media    OCTUS  '), 'media octus');
  assert.deepEqual(searchTokens('  rahul   sharma  - '), ['rahul', 'sharma']);
  assert.equal(buildLeadSearchCondition('   '), null);
});

test('strict pass: words in any order, extra spaces, spaces inside words, phone separators', () => {
  const ok = (q: string) => matches(buildLeadSearchCondition(q), lead);
  assert.ok(ok('media octus'));
  assert.ok(ok('  octus    media '));        // order + random spaces
  assert.ok(ok('mediaoctus'));               // missing space
  assert.ok(ok('med ia octus'));             // space in the wrong place
  assert.ok(ok('sharma indore'));            // words from different fields
  assert.ok(ok('9826012345'));               // stored as "98260 12345"
  assert.ok(ok('98260-12345'));
  assert.equal(ok('a.b(c'), false);          // regex characters are escaped, no throw
  assert.ok(!ok('media mumbai'));            // every word must match
});

test('edit distance counts swaps as one', () => {
  assert.equal(editDistance('sharma', 'shamra', 2), 1);
  assert.equal(editDistance('octus', 'octsu', 2), 1);
  assert.equal(editDistance('indore', 'indor', 2), 1);
  assert.ok(editDistance('abc', 'xyz', 1) > 1);
});

test('fuzzy pass: misspellings and partial words', () => {
  assert.ok(fuzzyLeadScore(lead, 'meida ocuts') > 0);   // swapped letters
  assert.ok(fuzzyLeadScore(lead, 'rahool sharam') > 0);
  assert.ok(fuzzyLeadScore(lead, 'indor') > 0);
  assert.ok(fuzzyLeadScore(lead, 'medai  octs') > 0);
  assert.ok(fuzzyLeadScore(lead, 'sharm') > 0);         // still typing
  assert.equal(fuzzyLeadScore(lead, 'bhopal'), 0);      // genuinely different
  assert.equal(fuzzyLeadScore(lead, 'xy'), 0);          // too short to guess
  assert.equal(fuzzyLeadScore(lead, '98261'), 0);       // numbers are not guessed
});

test('fuzzy pass ranks the closer match higher', () => {
  const other = { ...lead, companyName: 'Medina Outdoor', contactPerson: 'Amit Verma' };
  assert.ok(fuzzyLeadScore(lead, 'media octs') > fuzzyLeadScore(other, 'media octs'));
});
