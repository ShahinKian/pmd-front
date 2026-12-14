import type { NextRequest } from "next/server";
import { authenticatedBaseInfoRoute } from "@/lib/base-info/auth-route";
import { BaseInfoError } from "@/lib/base-info/types";
import { positiveRouteId } from "@/lib/base-info/route";
import { baseInfoService } from "@/lib/base-info/service";
import { currentTehranDate, isPlanActiveOn, readPlanPeriod } from "@/lib/base-info/plan-period";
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
    if (request.nextUrl.searchParams.get("activeOnly") !== "true") return plans;

    const today = currentTehranDate();
    const active: BaseInfoItem[] = [];
    let scheduleUnavailableCount = 0;
    const batchSize = 6;
    for (let offset = 0; offset < plans.Data.length; offset += batchSize) {
      const batch = plans.Data.slice(offset, offset + batchSize);
      const periods = await Promise.allSettled(batch.map(async plan => {
        if (plan.Disabled) return undefined;
        const id = positiveRouteId(plan.Value, "planId");
        const listed = readPlanPeriod(plan, id);
        return listed ?? readPlanPeriod((await baseInfoService.getPlanDetail(id)).Data, id);
      }));

      periods.forEach((result, index) => {
        if (result.status === "rejected" || result.value === null) scheduleUnavailableCount++;
        else if (result.value && isPlanActiveOn(result.value, today)) active.push(batch[index]);
      });
    }
    return { ...plans, Data: active, ScheduleUnavailableCount: scheduleUnavailableCount };
  });
}
