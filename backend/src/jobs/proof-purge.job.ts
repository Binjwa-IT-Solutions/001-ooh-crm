import { purgeDeletedProofs } from '../modules/proofs/proof.service.js';

/**
 * PROOF PURGE JOB
 *
 * Runs daily. Proofs and Campaign POW records deleted more than
 * PROOF_TRASH_RETENTION_DAYS (14) ago are removed permanently — proof image
 * files from storage first, then the records. Safe to re-run.
 */
export async function proofPurgeJob(): Promise<{ proofs: number; files: number; campaignPows: number; failed: number }> {
  try {
    const result = await purgeDeletedProofs();
    if (result.proofs || result.campaignPows || result.failed) {
      console.log(
        `[job:proof-purge] removed ${result.proofs} proof(s) (${result.files} file(s)) and ` +
          `${result.campaignPows} Campaign POW record(s); ${result.failed} will be retried.`,
      );
    }
    return result;
  } catch (error) {
    console.error('[job:proof-purge] failed:', error);
    return { proofs: 0, files: 0, campaignPows: 0, failed: 0 };
  }
}
