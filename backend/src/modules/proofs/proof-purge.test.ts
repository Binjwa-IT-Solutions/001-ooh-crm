import assert from 'node:assert/strict';
import test, { before, after } from 'node:test';
import mongoose from 'mongoose';

import { connectDatabase, disconnectDatabase, assertTestDatabase } from '../../core/db/connect.js';
import { Proof, CampaignPow } from './proof.model.js';
import {
  PROOF_TRASH_RETENTION_DAYS,
  listDeletedProofs,
  purgeDeletedProofs,
  restoreCampaignPow,
  restoreProof,
} from './proof.service.js';

const DAY = 24 * 60 * 60 * 1000;
const TAG = 'PURGE-TEST';

async function cleanup() {
  await Proof.deleteMany({ locationName: TAG });
  await CampaignPow.deleteMany({ campaignName: TAG });
}

before(async () => {
  await connectDatabase({ isTestConnection: true });
  assertTestDatabase();
  await cleanup();
});

after(async () => {
  assertTestDatabase();
  await cleanup();
  await disconnectDatabase();
});

test('deleted proofs are kept for the retention window, then purged', async () => {
  const now = new Date();
  const old = new Date(now.getTime() - (PROOF_TRASH_RETENTION_DAYS + 1) * DAY);
  const recent = new Date(now.getTime() - 1 * DAY);

  // Keys that don't exist in storage: nothing to remove, record still purged.
  const expired = await Proof.create({ locationName: TAG, originalImageKey: `proofs/purge-test/${Date.now()}-a.jpg`, deletedAt: old });
  const fresh = await Proof.create({ locationName: TAG, originalImageKey: `proofs/purge-test/${Date.now()}-b.jpg`, deletedAt: recent });
  const live = await Proof.create({ locationName: TAG, originalImageKey: `proofs/purge-test/${Date.now()}-c.jpg` });
  const oldPow = await CampaignPow.create({
    campaignId: new mongoose.Types.ObjectId(),
    campaignName: TAG,
    status: 'Complete',
    deletedAt: old,
  });
  const freshPow = await CampaignPow.create({
    campaignId: new mongoose.Types.ObjectId(),
    campaignName: TAG,
    status: 'Complete',
    deletedAt: recent,
  });

  const result = await purgeDeletedProofs(now);
  assert.ok(result.proofs >= 1);
  assert.ok(result.campaignPows >= 1);

  assert.equal(await Proof.exists({ _id: expired._id }), null, 'expired proof purged');
  assert.ok(await Proof.exists({ _id: fresh._id }), 'recently deleted proof kept (still recoverable)');
  assert.ok(await Proof.exists({ _id: live._id }), 'live proof untouched');
  assert.equal(await CampaignPow.exists({ _id: oldPow._id }), null, 'expired Campaign POW purged');
  assert.ok(await CampaignPow.exists({ _id: freshPow._id }), 'recent Campaign POW kept');

  // The recently deleted list shows the kept ones with days left, and restore brings them back
  const trash = await listDeletedProofs();
  const row = trash.proofs.find((p) => p.id === String(fresh._id));
  assert.ok(row, 'recently deleted proof is listed');
  assert.equal(row.daysLeft, PROOF_TRASH_RETENTION_DAYS - 1);
  assert.ok(trash.campaignPows.some((p) => p.id === String(freshPow._id)));
  assert.ok(!trash.proofs.some((p) => p.id === String(live._id)), 'live proof not listed');

  await restoreProof(String(fresh._id));
  assert.equal((await Proof.findById(fresh._id))?.deletedAt ?? null, null);
  await restoreCampaignPow(String(freshPow._id));
  assert.equal((await CampaignPow.findById(freshPow._id))?.deletedAt ?? null, null);
  await assert.rejects(restoreProof(String(expired._id)), /not found/);
});
