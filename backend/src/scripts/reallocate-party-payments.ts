import mongoose from 'mongoose';

import { config } from '../config/index.js';
import {
  allClientKeys,
  allVendorIds,
  reallocateClient,
  reallocateVendor,
  type ReallocationReport,
} from '../modules/finance/services/allocation.service.js';

/**
 * Party payments, oldest bill first: spreads every client's payments over its sales
 * invoices, and every vendor's payments over its purchase invoices, oldest first
 * (what Record Payment now does for new payments). Payments recorded against a single
 * invoice / purchase invoice before this are taken into their party's FIFO too.
 *
 * Usage:
 *   npm run reallocate:party-payments           # report only, changes nothing
 *   npm run reallocate:party-payments -- --fix  # apply
 *
 * Check which database config.mongoUri points at before using --fix.
 */
const rs = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

function print(label: string, r: ReallocationReport) {
  if (!r.payments && !r.bills.length) return false;
  console.log(`${label}  (${r.payments} payment${r.payments === 1 ? '' : 's'} re-linked)`);
  for (const b of r.bills) console.log(`    ${b.number}: received ${rs(b.from)} -> ${rs(b.to)}`);
  return true;
}

async function main(fix: boolean) {
  await mongoose.connect(config.mongoUri);
  console.log(`Database: ${mongoose.connection.host} / ${mongoose.connection.name}`);
  console.log(fix ? 'Mode: FIX\n' : 'Mode: report only (add --fix to apply)\n');

  try {
    let changed = 0;
    console.log('— Clients —');
    for (const key of await allClientKeys()) {
      if (print(key, await reallocateClient(key, null, { dryRun: !fix }))) changed += 1;
    }
    console.log('\n— Vendors —');
    for (const id of await allVendorIds()) {
      if (print(`v:${id}`, await reallocateVendor(id, { dryRun: !fix }))) changed += 1;
    }
    console.log(`\n${changed} part${changed === 1 ? 'y' : 'ies'} ${fix ? 'updated' : 'would change'}.`);
  } finally {
    await mongoose.disconnect();
  }
}

main(process.argv.includes('--fix')).catch((err) => {
  console.error(err);
  process.exit(1);
});
