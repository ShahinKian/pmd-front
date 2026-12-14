import type { NextRequest } from "next/server";
import { authenticatedBaseInfoRoute } from "@/lib/base-info/auth-route";
import { BaseInfoError } from "@/lib/base-info/types";
import { positiveRouteId } from "@/lib/base-info/route";
import { baseInfoService } from "@/lib/base-info/service";
import { compareActivePlansFirst, currentTehranDate, isPlanDisabled, jalaliYearPeriod, periodsOverlap, planAvailability, readPlanPeriod } from "@/lib/base-info/plan-period";
import type { PlanSchedule } from "@/lib/base-info/plan-period";
import type { BaseInfoItem } from "@/lib/base-info/types";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ networkId: string }> },
) {
  return authenticatedBaseInfoRoute(request, async () => {
    const { networkId } = await params;
    const networkGroupId = request.nextUrl.searchParams.get("networkGroupId");
    if (!networkGroupId) throw new BaseInfoError("BAD_REQUEST", "networkGroupId is required.", 400);
    const plans = await baseInfoService.getPlans(
      positiveRouteId(networkId, "networkId"), positiveRouteId(networkGroupId, "networkGroupId"),
    );
    const currentYear = request.nextUrl.searchParams.get("currentYear") === "true";
    const activeOnly = request.nextUrl.searchParams.get("activeOnly") === "true";
    if (!currentYear && !activeOnly) return plans;

    const today = currentTehranDate();
    const year = jalaliYearPeriod(today);
    const matching: (BaseInfoItem & PlanSchedule)[] = [];
    let scheduleUnavailableCount = 0;
    const batchSize = 6;
    for (let offset = 0; offset < plans.Data.length; offset += batchSize) {
      const batch = plans.Data.slice(offset, offset + batchSize);
      const periods = await Promise.allSettled(batch.map(async plan => {
        const id = positiveRouteId(plan.Value, "planId");
        let period = readPlanPeriod(plan, id);
        let disabled = isPlanDisabled(plan, id);
        if (!period && (currentYear || !disabled)) {
          const { Data } = await baseInfoService.getPlanDetail(id);
          period = readPlanPeriod(Data, id);
          disabled ||= isPlanDisabled(Data, id);
        }
        if (!period) return disabled && !currentYear ? undefined : null;
        return { period, availability: planAvailability(period, today, disabled) };
      }));

      periods.forEach((result, index) => {
        const plan = batch[index];
        if (result.status === "rejected" || result.value === null) {
          scheduleUnavailableCount++;
          if (currentYear) {
            matching.push({
              ...plan,
              startDate: null,
              endDate: null,
              availability: isPlanDisabled(plan, Number(plan.Value)) ? "disabled" : "unverified",
              Disabled: true,
            });
          }
        } else if (result.value) {
          const { period, availability } = result.value;
          if (currentYear ? periodsOverlap(period, year) : availability === "active") {
            matching.push({ ...plan, ...period, availability, Disabled: availability !== "active" });
          }
        }
      });
    }
    return { ...plans, Data: matching.sort(compareActivePlansFirst), Today: today, ScheduleUnavailableCount: scheduleUnavailableCount };
  });
}
