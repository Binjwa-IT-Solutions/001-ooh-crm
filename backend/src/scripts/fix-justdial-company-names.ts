import mongoose from 'mongoose';
import { config } from '../config/index.js';
import { Lead } from '../modules/leads/leads.model.js';

/**
 * One-time fix: JustDial leads were saved with companyName = our own JD
 * listing name ("Media Octus") instead of the customer. Replace it with the
 * contact person's name.
 *
 * Dry run (default):  npx tsx src/scripts/fix-justdial-company-names.ts
 * Apply changes:      npx tsx src/scripts/fix-justdial-company-names.ts --apply
 */
async function main() {
  const apply = process.argv.includes('--apply');
  await mongoose.connect(config.mongoUri);

  try {
    const leads = await Lead.find({
      source: 'JustDial',
      companyName: /^\s*media\s*octus\s*$/i,
    })
      .select('_id companyName contactPerson')
      .lean();

    console.log(`Found ${leads.length} JustDial lead(s) with companyName "Media Octus".`);

    let updated = 0;
    for (const lead of leads as any[]) {
      const newName = String(lead.contactPerson || '').trim() || 'JustDial Lead';
      console.log(`  ${lead._id}: "${lead.companyName}" -> "${newName}"`);
      if (apply) {
        await Lead.updateOne({ _id: lead._id }, { $set: { companyName: newName } });
        updated++;
      }
    }

    console.log(apply ? `Updated ${updated} lead(s).` : 'Dry run only. Re-run with --apply to save.');
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
