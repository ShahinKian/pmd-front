"use client";

import useSWR from "swr";
import { CalendarClock, FolderKanban } from "lucide-react";
import DashboardShell, { Breadcrumb } from "@/components/layout/dashboard-shell";
import { apiErrorMessage } from "@/lib/http/client";
import { useSession } from "@/hooks/use-session";
import { displayDate } from "@/lib/certificate/format";
import { planAvailabilityLabels, type ScheduledProviderPlans, type PlanScheduleIssue } from "@/lib/plan-providers/types";

const scheduleIssueLabels: Record<PlanScheduleIssue, string> = {
  CONFIGURATION: "تنظیمات اتصال سرویس اطلاعات پایه کامل نیست.",
  UNAUTHORIZED: "سرویس اطلاعات پایه دسترسی را نپذیرفت.",
  NETWORK: "سرور برنامه به سرویس اطلاعات پایه دسترسی ندارد.",
  TIMEOUT: "سرویس اطلاعات پایه در زمان مقرر پاسخ نداد.",
  INVALID_RESPONSE: "پاسخ سرویس اطلاعات پایه قالب مورد انتظار را ندارد.",
  INVALID_PERIOD: "پاسخ سرویس بازهٔ شروع و پایان قابل استفاده ندارد.",
  BAD_REQUEST: "سرویس اطلاعات پایه درخواست این برنامه را نپذیرفت.",
  UPSTREAM: "سرویس اطلاعات پایه در دریافت جزئیات این برنامه خطا داد.",
};

export default function MyPlansPage() {
  const { data: session } = useSession();
  const isProvider = session?.user.roles.includes("Providers") ?? false;
  const { data, error, isLoading, isValidating, mutate } = useSWR<ScheduledProviderPlans>(
    isProvider ? "/plan-providers/my/plans/enriched?currentYear=true" : null,
  );

  return (
    <DashboardShell>
      <Breadcrumb items={[{ label: "داشبورد", href: "/dashboard" }, { label: "برنامه‌های من" }]} />
      <div className="page-head">
        <div>
          <h1 className="page-title">برنامه‌های من</h1>
          <p className="page-description">برنامه‌های تخصیص‌یافته در سال شمسی جاری</p>
          {data?.today && <p className="muted text-sm">امروز {displayDate(data.today)}</p>}
        </div>
      </div>

      {session && !isProvider ? (
        <div className="alert alert-error">این صفحه فقط برای کاربران دارای نقش تهیه‌کننده قابل استفاده است.</div>
      ) : null}

      {isLoading ? <div className="card">در حال دریافت برنامه‌ها...</div> : null}
      {error ? <div className="alert alert-error">{apiErrorMessage(error, "دریافت برنامه‌های تهیه‌کننده انجام نشد.")}</div> : null}

      {data && (data.scheduleUnavailableCount > 0 || data.nameUnavailableCount > 0) ? (
        <div className="alert alert-error mb-4" role="alert">
          <div>
            {data.scheduleUnavailableCount > 0 &&
              <p>بازهٔ زمانی {data.scheduleUnavailableCount.toLocaleString("fa-IR")} برنامه نامشخص است. این برنامه‌ها در فهرست غیرفعال‌اند.</p>}
            {data.nameUnavailableCount > 0 &&
              <p>نام {data.nameUnavailableCount.toLocaleString("fa-IR")} برنامه دریافت نشد. شناسهٔ آن‌ها در فهرست آمده است.</p>}
            {data.scheduleIssues?.map(issue => <p key={issue}>{scheduleIssueLabels[issue]}</p>)}
          </div>
          <button type="button" className="underline" disabled={isValidating} onClick={() => void mutate()}>
            {isValidating ? "در حال بررسی…" : "تلاش مجدد"}
          </button>
        </div>
      ) : null}

      {data?.plans.length ? (
        <section className="card" style={{padding:0,overflow:"hidden"}}>
          <table className="w-full text-right text-sm">
            <thead className="bg-default-50"><tr><th className="p-3">نام برنامه</th><th className="p-3">بازه برنامه</th><th className="p-3">وضعیت</th><th className="p-3">تاریخ تخصیص</th></tr></thead>
            <tbody className="divide-y divide-default-100">
              {data.plans.map((plan) => (
                <tr key={plan.planId} className={plan.availability === "active" ? undefined : "text-default-500"}>
                  <td className="p-3"><div className="flex items-center gap-2"><FolderKanban size={18}/><strong>{plan.title}</strong></div></td>
                  <td className="p-3">{plan.startDate && plan.endDate ? `${displayDate(plan.startDate)} تا ${displayDate(plan.endDate)}` : "نامشخص"}</td>
                  <td className="p-3">{planAvailabilityLabels[plan.availability]}</td>
                  <td className="p-3 muted"><span className="inline-flex items-center gap-2"><CalendarClock size={14}/>{new Date(plan.assignedAt).toLocaleString("fa-IR")}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      {data?.plans.length === 0 && data.scheduleUnavailableCount === 0 ? (
        <div className="card" style={{textAlign:"center",padding:36}}>
          <FolderKanban size={30} style={{margin:"0 auto 10px"}}/>
          <strong>{data.assignedCount === 0
            ? "هنوز برنامه‌ای به حساب تهیه‌کنندهٔ شما تخصیص داده نشده است."
            : "از برنامه‌های تخصیص‌یافته، موردی برای سال شمسی جاری یافت نشد."}</strong>
        </div>
      ) : null}
    </DashboardShell>
  );
}
