import DateObject from "react-date-object";
import persian from "react-date-object/calendars/persian";
import gregorian from "react-date-object/calendars/gregorian";
import { asciiDigits } from "@/lib/number-input";

const tehranDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tehran" });
export const currentTehranDate = () => tehranDay.format(new Date());

function calendarDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:[T ].*)?$/.exec(asciiDigits(value.trim()));
  if (!match) return null;
  const [, year, month, day] = match;
  const key = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  if (Number(year) >= 1300 && Number(year) < 1500) {
    const date = new DateObject({ calendar: persian, date: key, format: "YYYY-MM-DD" });
    return date.isValid && date.format("YYYY-MM-DD") === key
      ? date.convert(gregorian).format("YYYY-MM-DD") : null;
  }

  const date = new Date(`${key}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== key ? null : key;
}

export type PlanPeriod = { startDate: string; endDate: string };

export function isPlanActiveOn(period: PlanPeriod, date: string): boolean {
  return period.startDate <= date && date <= period.endDate;
}

export type PlanAvailability = "active" | "upcoming" | "expired" | "disabled" | "unverified";

export function compareActivePlansFirst(
  left: { availability: PlanAvailability },
  right: { availability: PlanAvailability },
): number {
  return Number(right.availability === "active") - Number(left.availability === "active");
}

export type PlanSchedule =
  | (PlanPeriod & { availability: Exclude<PlanAvailability, "unverified"> })
  | { startDate: null; endDate: null; availability: "unverified" | "disabled" };

export function jalaliYearPeriod(today: string): PlanPeriod {
  const date = new DateObject({ calendar: gregorian, date: today, format: "YYYY-MM-DD" }).convert(persian);
  const firstDay = new DateObject({ year: date.year, month: 1, day: 1, calendar: persian });
  return {
    startDate: new DateObject(firstDay).convert(gregorian).format("YYYY-MM-DD"),
    endDate: firstDay.add(1, "year").subtract(1, "day").convert(gregorian).format("YYYY-MM-DD"),
  };
}

export function periodsOverlap(first: PlanPeriod, second: PlanPeriod): boolean {
  return first.startDate <= second.endDate && second.startDate <= first.endDate;
}

export function planAvailability(period: PlanPeriod, today: string, disabled: boolean): Exclude<PlanAvailability, "unverified"> {
  if (disabled) return "disabled";
  if (period.startDate > today) return "upcoming";
  if (period.endDate < today) return "expired";
  return "active";
}

function readPlanFields(data: unknown, planId: number) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const fields = Object.fromEntries(Object.entries(data).map(([key, value]) => [key.replace(/[_-]/g, "").toLowerCase(), value]));
  return fields.planid != null && Number(fields.planid) !== planId ? null : fields;
}

export function isPlanDisabled(data: unknown, planId: number): boolean {
  const fields = readPlanFields(data, planId);
  if (!fields) return false;
  const status = typeof fields.status === "string" ? fields.status.trim().toLowerCase() : "";
  return fields.disabled === true || fields.isactive === false ||
    [fields.iscancelled, fields.iscanceled, fields.isvoided, fields.isinvalid].includes(true) ||
    ["cancelled", "canceled", "void", "voided", "invalid", "باطل", "ابطال شده", "ابطال‌شده", "لغوشده", "لغو شده"].includes(status);
}

// Some catalog rows carry the schedule as a parenthesized suffix in their title.
const titlePeriod = /\(\s*(\d{4}[/-]\d{1,2}[/-]\d{1,2})\s*(?:[-–—−]|تا)\s*(\d{4}[/-]\d{1,2}[/-]\d{1,2})\s*\)\s*$/u;

function validatedPeriod(start: unknown, end: unknown): PlanPeriod | null {
  const startDate = calendarDate(start);
  const endDate = calendarDate(end);
  return startDate && endDate && startDate <= endDate ? { startDate, endDate } : null;
}

function readTitlePeriod(value: unknown): PlanPeriod | null {
  if (typeof value !== "string") return null;
  const title = asciiDigits(value).replace(/[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, "");
  const dates = titlePeriod.exec(title);
  return dates ? validatedPeriod(dates[1], dates[2]) : null;
}

export function readPlanPeriod(data: unknown, planId: number): PlanPeriod | null {
  const fields = readPlanFields(data, planId);
  if (!fields) return null;

  for (const [start, end] of [
    ["broadcaststartdate", "broadcastenddate"],
    ["startbroadcastdate", "endbroadcastdate"],
    ["planstartdate", "planenddate"],
    ["startdate", "enddate"],
    ["fromdate", "todate"],
  ]) {
    const period = validatedPeriod(fields[start], fields[end]);
    if (period) return period;
  }

  return readTitlePeriod(fields.text) ?? readTitlePeriod(fields.planname);
}
