import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticatedPmdFetch } from "@/lib/auth/request";
import { readUpstreamBody } from "@/lib/auth/upstream";
import { baseInfoService } from "@/lib/base-info/service";
import { BaseInfoError, type BaseInfoItem } from "@/lib/base-info/types";
import { compareActivePlansFirst, currentTehranDate, isPlanActiveOn, isPlanDisabled, jalaliYearPeriod, periodsOverlap, planAvailability, readPlanPeriod } from "@/lib/base-info/plan-period";
import type { ScheduledProviderPlans, PlanProviderLink, PlanScheduleIssue } from "@/lib/plan-providers/types";

type ResolvedPlan = {
  title: string | null;
  networkId: number;
  networkGroupId: number;
  period: ReturnType<typeof readPlanPeriod>;
  disabled: boolean;
};

function positiveInt(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function readPlanIdentity(data: unknown, planId: number) {
  const sources = Array.isArray(data) ? data : [data];
  const matches = sources.flatMap(source => {
    if (!source || typeof source !== "object" || Array.isArray(source)) return [];
    const fields = Object.fromEntries(Object.entries(source).map(([key, value]) => [key.toLowerCase(), value]));
    return positiveInt(fields.planid) === planId ? [fields] : [];
  });
  const fields = matches.length === 1 ? matches[0] : undefined;
  const name = fields?.planname;
  return {
    title: typeof name === "string" && name.trim() ? name.trim() : null,
    networkId: positiveInt(fields?.networkid),
    networkGroupId: positiveInt(fields?.networkgroupid),
  };
}

async function resolvePlanNames(planIds: number[]): Promise<Map<number, ResolvedPlan>> {
  const unresolved = new Set(planIds);
  const resolved = new Map<number, ResolvedPlan>();

  if (unresolved.size === 0) return resolved;

  const networksResponse = await baseInfoService.getNetworks();
  const networks = Array.isArray(networksResponse.Data) ? networksResponse.Data : [];

  for (const network of networks) {
    if (unresolved.size === 0) break;

    const networkId = positiveInt(network.Value);
    if (!networkId || network.Disabled) continue;

    let groups: BaseInfoItem[] = [];
    try {
      const groupsResponse = await baseInfoService.getNetworkGroups(networkId);
      groups = Array.isArray(groupsResponse.Data) ? groupsResponse.Data : [];
    } catch {
      continue;
    }

    const groupIds = groups.flatMap((group) => {
      const id = positiveInt(group.Value);
      return id && !group.Disabled ? [id] : [];
    });
    const batchSize = 4;
    for (let start = 0; start < groupIds.length && unresolved.size; start += batchSize) {
      const batch = groupIds.slice(start, start + batchSize);
      const results = await Promise.allSettled(batch.map((groupId) => baseInfoService.getPlans(networkId, groupId)));

      for (const [index, result] of results.entries()) {
        if (result.status === "rejected") continue;
        for (const plan of result.value.Data) {
          const planId = positiveInt(plan.Value);
          if (!planId || !unresolved.delete(planId)) continue;

          resolved.set(planId, {
            title: plan.Text?.trim() || null,
            networkId,
            networkGroupId: batch[index],
            period: readPlanPeriod(plan, planId),
            disabled: isPlanDisabled(plan, planId),
          });
        }
      }
    }
  }

  return resolved;
}

export async function GET(request: NextRequest) {
  const { response } = await authenticatedPmdFetch(
    request,
    "/api/plan-providers/my/plans",
  );

  if (!response.ok) {
    const body = await readUpstreamBody(response);
    return NextResponse.json(body, { status: response.status });
  }

  const body = await readUpstreamBody(response);
  const links = Array.isArray(body) ? body as PlanProviderLink[] : [];

  let resolved = new Map<number, ResolvedPlan>();
  let lookupError: unknown;
  try {
    resolved = await resolvePlanNames([...new Set(links.map(link => link.planId))]);
  } catch (error) {
    lookupError = error;
  }

  const enriched = links.map(link => {
    const plan = resolved.get(link.planId);
    return {
      ...link,
      title: plan?.title ?? "نام برنامه در دسترس نیست",
      networkId: plan?.networkId ?? null,
      networkGroupId: plan?.networkGroupId ?? null,
    };
  });

  const currentYear = request.nextUrl.searchParams.get("currentYear") === "true";
  if (!currentYear && request.nextUrl.searchParams.get("activeOnly") !== "true")
    return NextResponse.json(enriched);

  const today = currentTehranDate();
  const year = jalaliYearPeriod(today);
  const result: ScheduledProviderPlans = {
    today, assignedCount: links.length, plans: [], scheduleUnavailableCount: 0, scheduleIssues: [], nameUnavailableCount: 0,
  };
  const scheduleIssues = new Set<PlanScheduleIssue>();
  const batchSize = 6;
  for (let offset = 0; offset < links.length; offset += batchSize) {
    const batch = links.slice(offset, offset + batchSize);
    const periods = await Promise.allSettled(batch.map(async link => {
      const known = resolved.get(link.planId);
      let period = known?.period;
      let disabled = known?.disabled ?? false;
      let title = known?.title ?? null;
      let networkId = known?.networkId ?? null;
      let networkGroupId = known?.networkGroupId ?? null;

      // A missing server configuration affects every endpoint. An access error can be endpoint-specific.
      if (lookupError instanceof BaseInfoError && lookupError.code === "CONFIGURATION") throw lookupError;

      if (!period || (!title && (currentYear ? periodsOverlap(period, year) : isPlanActiveOn(period, today)))) {
        try {
          const { Data } = await baseInfoService.getPlanDetail(link.planId);
          period ??= readPlanPeriod(Data, link.planId);
          disabled ||= isPlanDisabled(Data, link.planId);
          const identity = readPlanIdentity(Data, link.planId);
          title ??= identity.title;
          networkId ??= identity.networkId;
          networkGroupId ??= identity.networkGroupId;
        } catch (error) {
          if (!period) throw error;
        }
      }

      if (!period) return { status: "invalid-period", title, networkId, networkGroupId, disabled } as const;
      const availability = planAvailability(period, today, disabled);
      if (currentYear ? !periodsOverlap(period, year) : availability !== "active") {
        return { status: "excluded" } as const;
      }

      if (!title) {
        try {
          const estimate = readPlanIdentity((await baseInfoService.getEstimate(link.planId)).Data, link.planId);
          title = estimate.title;
          if (networkId === null || estimate.networkId === networkId) {
            networkId ??= estimate.networkId;
            networkGroupId ??= estimate.networkGroupId;
          }
        } catch {
          // A verified schedule is still valid when its display name is unavailable.
        }
      }

      return {
        status: "included",
        missingName: !title,
        plan: {
          ...link,
          ...period,
          availability,
          title: title ?? `برنامه با شناسهٔ ${link.planId.toLocaleString("fa-IR", { useGrouping: false })}`,
          networkId,
          networkGroupId,
        },
      } as const;
    }));
    for (const [index, response] of periods.entries()) {
      if (response.status === "fulfilled" && response.value.status === "included") {
        result.plans.push(response.value.plan);
        if (response.value.missingName) result.nameUnavailableCount++;
        continue;
      }

      if (response.status === "fulfilled" && response.value.status === "excluded") continue;

      result.scheduleUnavailableCount++;
      const failure = response.status === "rejected" ? response.reason : null;
      scheduleIssues.add(failure instanceof BaseInfoError ? failure.code :
        response.status === "rejected" ? "UPSTREAM" : "INVALID_PERIOD");
      if (currentYear) {
        const link = batch[index];
        const identity = response.status === "fulfilled" ? response.value : resolved.get(link.planId);
        const title = identity?.title;
        result.plans.push({
          ...link,
          title: title ?? `برنامه با شناسهٔ ${link.planId.toLocaleString("fa-IR", { useGrouping: false })}`,
          networkId: identity?.networkId ?? null,
          networkGroupId: identity?.networkGroupId ?? null,
          startDate: null,
          endDate: null,
          availability: identity?.disabled ? "disabled" : "unverified",
        });
        if (!title) result.nameUnavailableCount++;
      }
    }
  }

  result.plans.sort(compareActivePlansFirst);
  result.scheduleIssues = [...scheduleIssues];

  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
