import type { BaseInfoErrorCode } from "@/lib/base-info/types";

export interface PlanProviderLink {
  planId: number;
  providerId: number;
  assignedAt: string;
}

export interface EnrichedProviderPlan extends PlanProviderLink {
  title: string;
  networkId: number | null;
  networkGroupId: number | null;
}

export type PlanScheduleIssue = BaseInfoErrorCode | "INVALID_PERIOD";

export interface ActiveProviderPlans {
  assignedCount: number;
  plans: (EnrichedProviderPlan & { startDate: string; endDate: string })[];
  scheduleUnavailableCount: number;
  nameUnavailableCount: number;
  scheduleIssues: PlanScheduleIssue[];
}
