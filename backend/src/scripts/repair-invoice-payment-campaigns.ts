import mongoose from 'mongoose';

import { config } from '../config/index.js';
import { PaymentIn } from '../modules/finance/models/paymentIn.model.js';
import { Invoice } from '../modules/finance/models/invoice.model.js';
import { campaignFinanceService } from '../modules/finance/services/campaignFinance.service.js';

/**
 * REPAIR: client payments recorded against an invoice used to be tied to a guessed
 * campaign: the first campaign in the database, whatever the invoice. This puts each
 * one back on its invoice's campaign (or none) and recalculates the campaigns involved.
 *
 * Usage:
 *   npm run repair:invoice-payments           # report only, changes nothing
 *   npm run repair:invoice-payments -- --fix  # apply
 *
 * Check which database config.mongoUri points at before using --fix.
 */
async function main(fix: boolean) {
  await mongoose.connect(config.mongoUri);
  console.log(`Database: ${mongoose.connection.host} / ${mongoose.connection.name}`);
  console.log(fix ? 'Mode: FIX\n' : 'Mode: report only (add --fix to apply)\n');

  try {
    const payments = await PaymentIn.find({ invoiceId: { $ne: null } })
      .select('_id campaignId invoiceId amount receivedAt')
      .lean();
    const invoiceIds = [...new Set(payments.map((p) => String(p.invoiceId)))];
    const invoices = await Invoice.find({ _id: { $in: invoiceIds } })
      .select('_id invoiceNumber campaignId')
      .lean();
    const byId = new Map(invoices.map((inv) => [String(inv._id), inv]));

    const touchedCampaigns = new Set<string>();
    let wrong = 0;

    for (const p of payments) {
      const inv = byId.get(String(p.invoiceId));
      if (!inv) continue;
      const should = inv.campaignId ? String(inv.campaignId) : null;
      const is = p.campaignId ? String(p.campaignId) : null;
      if (should === is) continue;

      wrong += 1;
      console.log(
        `${inv.invoiceNumber}  payment ${p._id}  ₹${(p.amount / 100).toLocaleString('en-IN')}  campaign ${is ?? 'none'} -> ${should ?? 'none'}`,
      );
      if (is) touchedCampaigns.add(is);
      if (should) touchedCampaigns.add(should);

      if (fix) {
        await PaymentIn.updateOne({ _id: p._id }, { $set: { campaignId: should ? inv.campaignId : null } });
      }
    }

    console.log(`\n${wrong} of ${payments.length} invoice payments are on the wrong campaign.`);

    if (fix && touchedCampaigns.size) {
      for (const id of touchedCampaigns) {
        await campaignFinanceService.updateCampaignFinance(id);
      }
      console.log(`Recalculated ${touchedCampaigns.size} campaign total(s).`);
    }
  } finally {
    await mongoose.disconnect();
  }
}

main(process.argv.includes('--fix')).catch((err) => {
  console.error(err);
  process.exit(1);
});
