const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function load(file, dependencies = {}) {
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const evaluate = vm.runInThisContext(`(function(exports, require) {
${code}
})`);
  evaluate(exports, name => dependencies[name] ?? require(name));
  return exports;
}

const planPeriods = load("lib/base-info/plan-period.ts", {
  "@/lib/number-input": load("lib/number-input.ts"),
});
const { isPlanDisabled, jalaliYearPeriod, periodsOverlap, planAvailability, readPlanPeriod } = planPeriods;
const { readEstimateHeader } = load("lib/base-info/estimate.ts", { "./types": load("lib/base-info/types.ts") });

test("normalizes the returned estimate ID, organization code and episode total", () => {
  const header = readEstimateHeader([{ id: "19", planId: "31", estimateOrganizationCode: "0081", partNumber: "24" }], 31);
  assert.equal(header.id, 19);
  assert.equal(header.organizationCode, "0081");
  assert.equal(header.partNumber, 24);
  assert.throws(() => readEstimateHeader({ Id: 19, PlanId: 31 }, 32));
  assert.throws(() => readEstimateHeader([{ Id: 19, PlanId: 31 }, { Id: 20, PlanId: 31 }], 31));
});

test("interprets ISO and Jalali broadcast periods as calendar dates", () => {
  const iso = readPlanPeriod({ PlanId: "31", StartDate: "2026-03-21T00:00:00", EndDate: "2026-03-28" }, 31);
  const jalali = readPlanPeriod({ PlanId: 31, BroadcastStartDate: "۱۴۰۵/۰۱/۰۱", BroadcastEndDate: "۱۴۰۵/۰۱/۰۸" }, 31);
  assert.equal(iso.startDate, "2026-03-21");
  assert.equal(iso.endDate, "2026-03-28");
  assert.equal(jalali.startDate, iso.startDate);
  assert.equal(jalali.endDate, iso.endDate);
  assert.equal(readPlanPeriod({ StartDate: "2026-02-29", EndDate: "2026-03-05" }, 31), null);
  assert.equal(readPlanPeriod({ StartDate: "2026-05-01", EndDate: "2026-04-30" }, 31), null);
});

const planWithDatedTitle = "|یک امضای مهم --(۱۴۰۵/۰۷/۲۷-۱۴۰۵/۱۲/۲۹)";

test("reads a valid date suffix from real catalog title format and prefers structured dates", () => {
  const expected = { startDate: "2026-10-19", endDate: "2027-03-20" };
  assert.deepEqual(readPlanPeriod({ Value: "31", Text: planWithDatedTitle }, 31), expected);
  assert.deepEqual(readPlanPeriod({ PlanId: 31, PlanName: "برنامه (١٤٠٥/٠٧/٢٧ تا ١٤٠٥/١٢/٢٩)\u200f" }, 31), expected);
  assert.equal(planAvailability(expected, "2026-12-14", false), "active");
  assert.deepEqual(readPlanPeriod({ Text: planWithDatedTitle, StartDate: "2026-11-01", EndDate: "2026-11-04" }, 31),
    { startDate: "2026-11-01", endDate: "2026-11-04" });
  assert.equal(readPlanPeriod({ Text: "برنامه (۱۴۰۵/۰۷/۳۰-۱۴۰۵/۰۷/۲۷)" }, 31), null);
  assert.equal(readPlanPeriod({ Text: "برنامه (۱۴۰۵/۰۷/۳۱-۱۴۰۵/۱۲/۲۹)" }, 31), null);
  assert.equal(readPlanPeriod({ PlanId: 32, Text: planWithDatedTitle }, 31), null);
});

test("shows only plans whose broadcast period includes today and diagnoses unavailable schedules", async () => {
  const { BaseInfoError } = load("lib/base-info/types.ts");
  const links = [31, 32, 33, 34, 35, 36, 37, 38].map(planId => ({
    planId, providerId: 7, assignedAt: "2026-03-01T00:00:00Z",
  }));
  const detailIds = [];
  const item = (id, fields = {}) => ({ Value: String(id), Text: `Plan ${id}`, Disabled: false, ...fields });
  const { GET } = load("app/api/plan-providers/my/plans/enriched/route.ts", {
    "next/server": { NextResponse: Response },
    "@/lib/auth/request": { authenticatedPmdFetch: async () => ({ response: Response.json(links) }) },
    "@/lib/auth/upstream": { readUpstreamBody: response => response.json() },
    "@/lib/base-info/types": { BaseInfoError },
    "@/lib/base-info/plan-period": { ...planPeriods, currentTehranDate: () => "2026-03-24" },
    "@/lib/base-info/service": { baseInfoService: {
      getNetworks: async () => ({ Data: [item(10)] }),
      getNetworkGroups: async () => ({ Data: [item(20)] }),
      getPlans: async () => ({ Data: [
        item(31, { StartDate: "2026-03-24", EndDate: "2026-03-24" }),
        ...links.slice(1, -2).map(link => item(link.planId)),
        item(37, { Disabled: true, StartDate: "2026-03-24", EndDate: "2026-03-25" }),
        item(38, { Text: planWithDatedTitle }),
      ] }),
      getPlanDetail: async planId => {
        detailIds.push(planId);
        if (planId === 32) return { Data: { PlanId: 32, StartDate: "2026-02-20", EndDate: "2026-03-01" } };
        if (planId === 33) return { Data: { PlanId: 33 } };
        if (planId === 34) throw new BaseInfoError("NETWORK", "internal network details");
        if (planId === 36) return { Data: { PlanId: 36, StartDate: "2026-03-25", EndDate: "2026-04-04" } };
        return { Data: { PlanId: 35, StartDate: "۱۴۰۵/۰۱/۰۱", EndDate: "۱۴۰۵/۰۱/۰۸" } };
      },
    } },
  });

  const response = await GET({ nextUrl: new URL("https://pmd.test/my/plans?activeOnly=true") });
  const result = await response.json();

  assert.deepEqual(result.plans.map(plan => plan.planId), [31, 35]);
  assert.deepEqual(result.scheduleIssues, ["INVALID_PERIOD", "NETWORK"]);
  assert.equal(result.scheduleUnavailableCount, 2);
  assert.deepEqual(detailIds, [32, 33, 34, 35, 36]);
  assert.equal(JSON.stringify(result).includes("internal network details"), false);

  const annual = await GET({ nextUrl: new URL("https://pmd.test/my/plans?currentYear=true") });
  assert.deepEqual((await annual.json()).plans.map(plan => [plan.planId, plan.availability]), [
    [31, "active"], [35, "active"], [33, "unverified"], [34, "unverified"], [36, "upcoming"], [37, "disabled"], [38, "upcoming"],
  ]);
});

test("uses plan detail and estimate names when the network catalog cannot load", async () => {
  const { BaseInfoError } = load("lib/base-info/types.ts");
  const links = [41, 42, 43, 44].map(planId => ({
    planId, providerId: 7, assignedAt: "2026-03-01T00:00:00Z",
  }));
  const detailIds = [];
  const estimateIds = [];
  const { GET } = load("app/api/plan-providers/my/plans/enriched/route.ts", {
    "next/server": { NextResponse: Response },
    "@/lib/auth/request": { authenticatedPmdFetch: async () => ({ response: Response.json(links) }) },
    "@/lib/auth/upstream": { readUpstreamBody: response => response.json() },
    "@/lib/base-info/types": { BaseInfoError },
    "@/lib/base-info/plan-period": { ...planPeriods, currentTehranDate: () => "2026-03-24" },
    "@/lib/base-info/service": { baseInfoService: {
      getNetworks: async () => { throw new BaseInfoError("UNAUTHORIZED", "Catalog access denied."); },
      getPlanDetail: async planId => {
        detailIds.push(planId);
        if (planId === 44) return { Data: { PlanId: 44, PlanName: "برنامهٔ بدون بازه" } };
        return { Data: {
          PlanId: planId, StartDate: "2026-03-24", EndDate: "2026-03-24",
          ...(planId === 41 ? { PlanName: "نام از جزئیات" } : {}),
        } };
      },
      getEstimate: async planId => {
        estimateIds.push(planId);
        return { Data: planId === 42
          ? [{ PlanId: "42", PlanName: "نام از برآورد", NetworkId: 10, NetworkGroupId: 20 }]
          : { PlanId: 999, PlanName: "نام برنامهٔ اشتباه" } };
      },
    } },
  });

  const response = await GET({ nextUrl: new URL("https://pmd.test/my/plans?activeOnly=true") });
  const result = await response.json();

  assert.deepEqual(detailIds, [41, 42, 43, 44]);
  assert.deepEqual(estimateIds, [42, 43]);
  assert.deepEqual(result.plans.map(({ planId, title }) => [planId, title]), [
    [41, "نام از جزئیات"], [42, "نام از برآورد"], [43, "برنامه با شناسهٔ ۴۳"],
  ]);
  assert.equal(result.plans[1].networkId, 10);
  assert.equal(result.plans[1].networkGroupId, 20);
  assert.equal(result.nameUnavailableCount, 1);
  assert.deepEqual(result.scheduleIssues, ["INVALID_PERIOD"]);
});

test("network program management marks annual plans unavailable while preserving active-only and unfiltered requests", async () => {
  const fullList = [
    { Value: "52", Text: "تا امروز", Disabled: false },
    { Value: "53", Text: "منقضی", Disabled: false, StartDate: "2026-03-20", EndDate: "2026-03-23" },
    { Value: "54", Text: "بدون تاریخ", Disabled: false },
    { Value: "55", Text: "آینده", Disabled: false, StartDate: "2026-03-25", EndDate: "2026-03-28" },
    { Value: "56", Text: "باطل", Disabled: false, IsCancelled: true, StartDate: "2026-03-22", EndDate: "2026-03-27" },
    { Value: "57", Text: "سال قبل", Disabled: false, StartDate: "2026-03-14", EndDate: "2026-03-20" },
    { Value: "58", Text: planWithDatedTitle, Disabled: false },
    { Value: "51", Text: "از امروز", Disabled: false, start_date: "2026-03-24", end_date: "2026-03-26" },
  ];
  const detailIds = [];
  const { GET } = load("app/api/base-info/plans/[networkId]/route.ts", {
    "@/lib/base-info/auth-route": { authenticatedBaseInfoRoute: async (_request, operation) => operation() },
    "@/lib/base-info/route": { positiveRouteId: Number },
    "@/lib/base-info/types": load("lib/base-info/types.ts"),
    "@/lib/base-info/plan-period": { ...planPeriods, currentTehranDate: () => "2026-03-24" },
    "@/lib/base-info/service": { baseInfoService: {
      getPlans: async (networkId, groupId) => {
        assert.equal(networkId, 10);
        assert.equal(groupId, 20);
        return { IsSuccess: true, Message: null, Data: fullList };
      },
      getPlanDetail: async planId => {
        detailIds.push(planId);
        return { Data: planId === 52 ? { PlanId: 52, StartDate: "2026-03-23", EndDate: "2026-03-24" } : { PlanId: planId } };
      },
    } },
  });
  const params = { params: Promise.resolve({ networkId: "10" }) };

  const management = await GET({ nextUrl: new URL("https://pmd.test/plans/10?networkGroupId=20&activeOnly=true") }, params);
  const annual = await GET({ nextUrl: new URL("https://pmd.test/plans/10?networkGroupId=20&currentYear=true") }, params);
  const existing = await GET({ nextUrl: new URL("https://pmd.test/plans/10?networkGroupId=20") }, params);

  assert.deepEqual(management.Data.map(plan => plan.Value), ["52", "51"]);
  assert.equal(management.ScheduleUnavailableCount, 1);
  assert.deepEqual(annual.Data.map(row => [row.Value, row.availability, row.Disabled]), [
    ["52", "active", false], ["51", "active", false], ["53", "expired", true], ["54", "unverified", true],
    ["55", "upcoming", true], ["56", "disabled", true], ["58", "upcoming", true],
  ]);
  assert.deepEqual(annual.Data.find(row => row.Value === "54"), {
    ...fullList.find(row => row.Value === "54"), Disabled: true, availability: "unverified", startDate: null, endDate: null,
  });
  assert.equal(annual.Today, "2026-03-24");
  assert.deepEqual(detailIds, [52, 54, 52, 54]);
  assert.deepEqual(existing.Data, fullList);
});

test("uses the current Jalali year boundaries and includes exact endpoints", () => {
  const year = jalaliYearPeriod("2026-03-24");
  assert.deepEqual(year, { startDate: "2026-03-21", endDate: "2027-03-20" });
  assert.equal(periodsOverlap({ startDate: "2025-01-01", endDate: year.startDate }, year), true);
  assert.equal(periodsOverlap({ startDate: "2025-01-01", endDate: "2026-03-20" }, year), false);
  assert.equal(planAvailability({ startDate: "2026-03-24", endDate: "2026-03-24" }, "2026-03-24", false), "active");
  assert.equal(isPlanDisabled({ PlanId: 31, Status: "باطل" }, 31), true);
  assert.equal(isPlanDisabled({ PlanId: 32, IsCancelled: true }, 31), false);
});
