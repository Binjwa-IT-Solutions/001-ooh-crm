export const EXCEPTION_TYPES = [
  'missing_or_rejected_proof',
  'campaign_past_deadline',
  'client_payment_outstanding',
  'vendor_payment_outstanding',
  'gps_mismatch',
  'failed_audit_check',
] as const;

export type ExceptionType = (typeof EXCEPTION_TYPES)[number];

export type ExceptionSeverity = 'HIGH' | 'MEDIUM' | 'LOW';

export interface ExceptionItem {
  id: string;
  type: ExceptionType;
  severity: ExceptionSeverity;
  title: string;
  description: string;
  source: string;
  entityType: 'campaign' | 'proof' | 'purchase_order' | 'invoice' | 'audit_result';
  entityId: string;
  campaignId?: string;
  campaignName?: string;
  city?: string;
  amount?: number;
  occurredAt: string;
  acknowledged: boolean;
  acknowledgedBy?: string;
  acknowledgedAt?: string;
  link: string;
  metadata?: Record<string, unknown>;
}

export interface ExceptionFilters {
  type?: string;
  city?: string;
  campaignId?: string;
  severity?: ExceptionSeverity;
  from?: string;
  to?: string;
  search?: string;
  includeAcknowledged?: boolean;
}

export interface ExceptionListResponse {
  data: ExceptionItem[];
  meta: {
    total: number;
    highSeverityCount: number;
    mediumSeverityCount: number;
  };
}

export interface ExceptionCountSummary {
  totalUnresolved: number;
  highSeverityCount: number;
  byType: Record<string, number>;
}
