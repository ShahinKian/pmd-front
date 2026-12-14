import type { PlanAvailability, PlanPeriod } from "@/lib/base-info/plan-period";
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

export const planAvailabilityLabels: Record<PlanAvailability, string> = {
  active: "فعال امروز",
  upcoming: "هنوز شروع نشده",
  expired: "پایان‌یافته",
  disabled: "باطل یا غیرفعال در اطلاعات پایه",
};

export interface ScheduledProviderPlans {
  today: string;
  assignedCount: number;
  plans: (EnrichedProviderPlan & PlanPeriod & { availability: PlanAvailability })[];
  scheduleUnavailableCount: number;
  nameUnavailableCount: number;
  scheduleIssues: PlanScheduleIssue[];
}
