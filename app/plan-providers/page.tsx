"use client";

import { useNetworkScope } from "@/hooks/use-network-scope";
import { NetworkSelect } from "@/components/ui/network-field";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useMemo, useState } from "react";
import useSWR from "swr";
import { Link2, Loader2, Save, Trash2, UsersRound } from "lucide-react";
import DashboardShell, { Breadcrumb } from "@/components/layout/dashboard-shell";
import { useSession } from "@/hooks/use-session";
import { apiClient, apiErrorMessage } from "@/lib/http/client";
import { showToast } from "@/lib/ui/toast";
import type { BaseInfoListResponse } from "@/lib/base-info/browser-types";
import { planAvailabilityLabels, type PlanProviderLink } from "@/lib/plan-providers/types";
import type { PlanSchedule } from "@/lib/base-info/plan-period";
import { displayDate } from "@/lib/certificate/format";
import { Switch } from "@/components/ui/switch";

import { normalizeSearch } from "@/lib/base-info/search";

function toPositiveInt(value: string): number | null {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export default function PlanProvidersPage() {
  const { data: session, isLoading: sessionLoading } = useSession();
  const roles = session?.user.roles ?? [];
  const canManage = Boolean(
    session?.isSystemAdmin || roles.includes("PlanManager"),
  );


  const [selectedNetwork, setNetworkId] = useState<number | null>(null);
  const networkScope = useNetworkScope(session, selectedNetwork?.toString());
  const networkId = toPositiveInt(networkScope.networkId);
  const [networkGroupId, setNetworkGroupId] = useState<number | null>(null);
  const [planId, setPlanId] = useState<number | null>(null);
  const [selectedProviderIds, setSelectedProviderIds] = useState<number[]>([]);
  const [providerSearch, setProviderSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [deletingProviderId, setDeletingProviderId] = useState<number | null>(null);

  const groupsUrl = networkId ? `/base-info/network-groups/${networkId}` : null;
  const plansUrl = canManage && networkId && networkGroupId ? `/base-info/plans/${networkId}?networkGroupId=${networkGroupId}&currentYear=true` : null;
  const { data: groups, isLoading: groupsLoading, error: groupsError } = useSWR<BaseInfoListResponse>(groupsUrl);
  const providersUrl = networkId ? `/base-info/providers/${networkId}` : null;

  const { data: plans, isLoading: plansLoading, isValidating: plansValidating, error: plansError, mutate: reloadPlans } =
    useSWR<Omit<BaseInfoListResponse, "Data"> & {
      Data: (BaseInfoListResponse["Data"][number] & PlanSchedule)[];
      Today: string;
      ScheduleUnavailableCount: number;
    }>(plansUrl);
  const selectedPlanIsActive = plans?.Data.some(plan => toPositiveInt(plan.Value) === planId && !plan.Disabled) ?? false;
  const assignmentsUrl = selectedPlanIsActive ? `/plan-providers/plans/${planId}/providers` : null;
  const { data: providers, isLoading: providersLoading, error: providersError } =
    useSWR<BaseInfoListResponse>(providersUrl);
  const {
    data: assignments,
    isLoading: assignmentsLoading,
    mutate: mutateAssignments,
  } = useSWR<PlanProviderLink[]>(assignmentsUrl);


  const planOptions = (plans?.Data ?? []).flatMap(item => {
    const id = toPositiveInt(item.Value);
    return id === null ? [] : [{ ...item, id }];
  });

  const providerOptions = useMemo(
    () =>
      (providers?.Data ?? [])
        .map((item) => ({
          id: toPositiveInt(item.Value),
          label: item.Text,
          disabled: item.Disabled,
        }))
        .filter((item): item is { id: number; label: string; disabled: boolean } => item.id !== null),
    [providers],
  );

  const search = normalizeSearch(providerSearch);
  const matchingProviders = search ? providerOptions.filter(provider => normalizeSearch(provider.label).includes(search)) : [];
  const visibleProviders = providerOptions.filter(provider => selectedProviderIds.includes(provider.id) || matchingProviders.slice(0, 30).some(match => match.id === provider.id));

  const assignedIds = useMemo(
    () => new Set((assignments ?? []).map((item) => item.providerId)),
    [assignments],
  );

  function changeNetwork(value: string) {
    setNetworkId(toPositiveInt(value));
    setNetworkGroupId(null);
    setProviderSearch("");
    setPlanId(null);
    setSelectedProviderIds([]);
  }

  function changeGroup(value: string) {
    setNetworkGroupId(toPositiveInt(value));
    setProviderSearch("");
    setPlanId(null);
    setSelectedProviderIds([]);
  }

  function changePlan(value: string) {
    setProviderSearch("");
    setPlanId(toPositiveInt(value));
    setSelectedProviderIds([]);
  }

  function toggleProvider(providerId: number) {
    setSelectedProviderIds((current) =>
      current.includes(providerId)
        ? current.filter((id) => id !== providerId)
        : [...current, providerId],
    );
  }

  async function addProviders() {
    if (!planId || !selectedPlanIsActive || selectedProviderIds.length === 0) {
      showToast({ type: "error", message: "حداقل یک تهیه‌کننده برای برنامه انتخاب کنید." });
      return;
    }

    setSaving(true);
    try {
      await apiClient.post(`/plan-providers/plans/${planId}/providers`, {
        providerIds: selectedProviderIds,
      });
      setSelectedProviderIds([]);
      await mutateAssignments();
      showToast({ type: "success", message: "تهیه‌کننده‌های برنامه با موفقیت ثبت شدند." });
    } catch (error) {
      showToast({
        type: "error",
        message: apiErrorMessage(error, "ثبت تهیه‌کننده برنامه انجام نشد."),
      });
    } finally {
      setSaving(false);
    }
  }

  async function removeProvider(providerId: number) {
    if (!planId) return;

    setDeletingProviderId(providerId);
    try {
      await apiClient.delete(
        `/plan-providers/plans/${planId}/providers/${providerId}`,
      );
      await mutateAssignments();
      showToast({ type: "success", message: "تهیه‌کننده از برنامه حذف شد." });
    } catch (error) {
      showToast({
        type: "error",
        message: apiErrorMessage(error, "حذف تهیه‌کننده از برنامه انجام نشد."),
      });
    } finally {
      setDeletingProviderId(null);
    }
  }

  return (
    <DashboardShell>
      <Breadcrumb
        items={[
          { label: "داشبورد", href: "/dashboard" },
          { label: "برنامه‌های شبکه" },
        ]}
      />

      <div className="page-head">
        <div>
          <h1 className="page-title">برنامه‌های شبکه</h1>
          <p className="page-description">
            مشاهده برنامه‌های شبکه و تخصیص یک یا چند تهیه‌کننده به هر برنامه
          </p>
        </div>
      </div>

      {sessionLoading ? <div className="card">در حال بررسی دسترسی...</div> : null}

      {session && !canManage ? (
        <div className="alert alert-error">
          این بخش فقط برای مدیر سیستم و مدیر طرح و برنامه‌ریزی مجاز است.
        </div>
      ) : null}

      {canManage ? (
        <>
          <section className="card" style={{marginBottom:18}}>
            <div className="form-grid">
              <NetworkSelect session={session} value={networkScope.networkId} loading={networkScope.loading}
                label="شبکه *" onChange={changeNetwork} />

              <label className="field">
                <span className="label">گروه شبکه *</span>
                <SearchableSelect className="select" value={networkGroupId ?? ""} onChange={(event) => changeGroup(event.target.value)} disabled={!networkId || groupsLoading}>
                  <option value="">{groupsLoading ? "در حال دریافت گروه‌ها..." : "انتخاب گروه"}</option>
                  {(groups?.Data ?? []).map((group) => {
                    const id = toPositiveInt(group.Value);
                    return id ? <option key={id} value={id} disabled={group.Disabled}>{group.Text}</option> : null;
                  })}
                </SearchableSelect>
              </label>
            </div>
          </section>

          {groupsError || plansError || providersError ? <div className="alert alert-error">دریافت اطلاعات پایه ناموفق بود؛ لطفاً اتصال سرویس و دسترسی‌های خود را بررسی کنید.</div> : null}

          {networkGroupId ? (
            <section className="card" style={{padding:0,overflow:"hidden",marginBottom:18}}>
              <div style={{padding:18,borderBottom:"1px solid var(--border)"}}>
                <strong>فهرست برنامه‌های امسال</strong>
                {plans?.Today && <div className="muted text-sm">امروز {displayDate(plans.Today)}</div>}
                <div className="muted" style={{fontSize:12,marginTop:4}}>برای مدیریت تهیه‌کننده، روی «تهیه‌کننده برنامه» کلیک کنید.</div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-right text-sm">
                  <thead className="bg-default-50"><tr><th className="p-3">نام برنامه</th><th className="p-3">بازهٔ پخش</th><th className="p-3">وضعیت</th><th className="p-3">عملیات</th></tr></thead>
                  <tbody className="divide-y divide-default-100">
                    {planOptions.map(plan => (
                      <tr key={plan.id} className={planId===plan.id?"bg-green-50/60":""}>
                        <td className="p-3 font-semibold">{plan.Text}</td>
                        <td className="p-3">{plan.startDate && plan.endDate ? `${displayDate(plan.startDate)} تا ${displayDate(plan.endDate)}` : "نامشخص"}</td>
                        <td className="p-3">{planAvailabilityLabels[plan.availability]}</td>
                        <td className="p-3">
                          <button
                            type="button"
                            className={planId===plan.id?"btn btn-primary":"btn btn-outline"}
                            disabled={plan.Disabled}
                            onClick={()=>changePlan(String(plan.id))}
                          >
                            <UsersRound size={16}/>تهیه‌کننده برنامه
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {plansLoading?<div className="p-5 muted">در حال دریافت برنامه‌ها...</div>:null}
              {plans?.ScheduleUnavailableCount ? <div className="p-5 text-sm" role="alert">
                بازهٔ زمانی {plans.ScheduleUnavailableCount.toLocaleString("fa-IR")} برنامه نامشخص است. گزینهٔ تخصیص برای این موارد غیرفعال است.{" "}
                <button className="underline" type="button" disabled={plansValidating} onClick={() => void reloadPlans()}>تلاش مجدد</button>
              </div> : null}
              {plans && !plansLoading && !plansError && !plans.ScheduleUnavailableCount && planOptions.length === 0 ?
                <div className="p-6 text-center muted">برنامه‌ای برای سال شمسی جاری در این گروه یافت نشد.</div> : null}
            </section>
          ) : null}

          {selectedPlanIsActive ? (
            <div className="grid grid-2">
              <section className="card">
                <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:16}}>
                  <div className="stat-icon"><UsersRound size={20}/></div>
                  <div>
                    <strong>افزودن تهیه‌کننده</strong>
                    <div className="muted" style={{fontSize:12,marginTop:3}}>
                      تهیه‌کننده‌های همان شبکه نمایش داده می‌شوند.
                    </div>
                  </div>
                </div>

                {providersLoading ? (
                  <div className="muted">در حال دریافت تهیه‌کننده‌ها...</div>
                ) : null}

                <input className="input mb-3" aria-label="جست‌وجوی تهیه‌کننده" placeholder="نام تهیه‌کننده را جست‌وجو کنید..." value={providerSearch} onChange={event => setProviderSearch(event.target.value)} />
                {!search ? <p className="muted mb-3">برای نمایش تهیه‌کنندگان، نام را جست‌وجو کنید.</p> : !providersLoading && !providersError && !matchingProviders.length ? <p className="muted mb-3">تهیه‌کننده‌ای یافت نشد.</p> : null}
                {matchingProviders.length > 30 ? <p className="muted mb-3">۳۰ نتیجه از {matchingProviders.length}؛ جست‌وجو را دقیق‌تر کنید.</p> : null}
                <div className="role-grid">
                  {visibleProviders.map((provider) => {
                    const alreadyAssigned = assignedIds.has(provider.id);
                    const active =
                      alreadyAssigned || selectedProviderIds.includes(provider.id);

                    return (
                      <div className={`role-card ${active ? "active" : ""}`} key={provider.id}>
                        <div className="role-title">
                          <strong>{provider.label}</strong>
                          <small>{alreadyAssigned ? "قبلاً به برنامه متصل شده" : "آماده تخصیص"}</small>
                        </div>
                        <Switch
                          checked={active}
                          disabled={provider.disabled || alreadyAssigned}
                          onCheckedChange={() => toggleProvider(provider.id)}
                        />
                      </div>
                    );
                  })}
                </div>

                {providerOptions.length === 0 && !providersLoading ? (
                  <div className="muted" style={{padding:"12px 0"}}>
                    تهیه‌کننده‌ای برای این شبکه دریافت نشد.
                  </div>
                ) : null}

                <button
                  type="button"
                  className="btn btn-primary"
                  style={{marginTop:18}}
                  onClick={addProviders}
                  disabled={saving || selectedProviderIds.length === 0}
                >
                  {saving ? <Loader2 size={17}/> : <Save size={17}/>}
                  {saving ? "در حال ثبت..." : `ثبت ${selectedProviderIds.length || ""} تهیه‌کننده`}
                </button>
              </section>

              <section className="card">
                <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:16}}>
                  <div className="stat-icon"><Link2 size={20}/></div>
                  <div>
                    <strong>تهیه‌کننده‌های فعلی برنامه</strong>
                    <div className="muted" style={{fontSize:12,marginTop:3}}>
                      تخصیص‌های ثبت‌شده برای این برنامه
                    </div>
                  </div>
                </div>

                {assignmentsLoading ? (
                  <div className="muted">در حال دریافت ارتباط‌های فعلی...</div>
                ) : null}

                {(assignments ?? []).map((assignment) => {
                  const provider = providerOptions.find(
                    (item) => item.id === assignment.providerId,
                  );
                  return (
                    <div
                      key={assignment.providerId}
                      style={{
                        display:"flex",
                        alignItems:"center",
                        justifyContent:"space-between",
                        gap:12,
                        padding:"11px 0",
                        borderBottom:"1px solid var(--border)",
                      }}
                    >
                      <div>
                        <div style={{fontWeight:700}}>
                          {provider?.label ?? "تهیه‌کننده"}
                        </div>
                      </div>

                      <button
                        type="button"
                        className="btn btn-outline"
                        onClick={() => removeProvider(assignment.providerId)}
                        disabled={deletingProviderId === assignment.providerId}
                        aria-label="حذف ارتباط"
                      >
                        {deletingProviderId === assignment.providerId
                          ? <Loader2 size={16}/>
                          : <Trash2 size={16}/>}
                        حذف
                      </button>
                    </div>
                  );
                })}

                {assignments?.length === 0 && !assignmentsLoading ? (
                  <div className="muted" style={{textAlign:"center",padding:28}}>
                    هنوز تهیه‌کننده‌ای به این برنامه تخصیص داده نشده است.
                  </div>
                ) : null}
              </section>
            </div>
          ) : (
            <section className="card" style={{textAlign:"center",padding:32}}>
              ابتدا شبکه، گروه و سپس برنامه را انتخاب کنید.
            </section>
          )}

        </>
      ) : null}
    </DashboardShell>
  );
}
