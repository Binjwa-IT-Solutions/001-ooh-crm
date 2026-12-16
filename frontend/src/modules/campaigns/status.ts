/**
 * Campaign statuses, as the forms show them. Older records still carry legacy values
 * (Draft, Approved, InProgress, Completed, Complete, Cancelled); statusGroup maps them in.
 */
export const CAMPAIGN_STATUS_GROUPS = ['In Progress', 'Campaign Live', 'Campaign End', 'Rejected'] as const;
export type CampaignStatusGroup = (typeof CAMPAIGN_STATUS_GROUPS)[number];

export function campaignStatusGroup(status?: string | null): CampaignStatusGroup | null {
  const s = (status || '').trim().toLowerCase();
  if (s === 'in progress' || s === 'inprogress' || s === 'draft' || s === 'approved') return 'In Progress';
  if (s === 'campaign live') return 'Campaign Live';
  if (s === 'campaign end' || s === 'complete' || s === 'completed') return 'Campaign End';
  if (s === 'rejected' || s === 'cancelled' || s === 'campaign rejected') return 'Rejected';
  return null;
}

/** Rejected (or legacy Cancelled) campaigns live on their own "Rejected" sub-page. */
export function isRejectedCampaign(status?: string | null): boolean {
  return campaignStatusGroup(status) === 'Rejected';
}
