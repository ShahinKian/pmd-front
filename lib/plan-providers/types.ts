import type { PlanAvailability, PlanSchedule } from "@/lib/base-info/plan-period";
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
  unverified: "بازهٔ زمانی نامشخص",
};

export interface ScheduledProviderPlans {
  today: string;
  assignedCount: number;
  plans: (EnrichedProviderPlan & PlanSchedule)[];
  scheduleUnavailableCount: number;
  nameUnavailableCount: number;
  scheduleIssues: PlanScheduleIssue[];
}
