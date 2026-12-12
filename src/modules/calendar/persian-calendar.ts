import { dateMinusDays, validDateOnly } from "@/src/core/time/local-date";
import { calendarMonthRange, persianDateParts } from "@/src/modules/calendar/calendar-grid";

export type OfficialCalendarDay = {
  date: string;
  shamsiDate: string;
  isHoliday: boolean;
  description: string | null;
};

const sourceBase = "https://api.persian-calendar.ir/api/v1/calendar/get-month";
const cacheDurationMs = 6 * 60 * 60 * 1000;
const staleLimitMs = 7 * 24 * 60 * 60 * 1000;
const months = new Map<string, { days: OfficialCalendarDay[]; fetchedAt: number }>();
const pending = new Map<string, Promise<OfficialCalendarDay[]>>();

export function normalizeProviderMonth(raw: unknown, year: number, month: number): OfficialCalendarDay[] {
  if (!raw || typeof raw !== "object" || !Array.isArray((raw as { data?: unknown }).data))
    throw new Error("INVALID_PROVIDER_RESPONSE");
  const rows = (raw as { data: unknown[] }).data;
  if (rows.length < 28 || rows.length > 31) throw new Error("INVALID_PROVIDER_MONTH");
  const seen = new Set<string>();
  return rows.map((value) => {
    if (!value || typeof value !== "object") throw new Error("INVALID_PROVIDER_DAY");
    const row = value as Record<string, unknown>;
    if (typeof row.date !== "string" || !validDateOnly(row.date) ||
      typeof row.shamsiDate !== "string" || typeof row.isHoliday !== "boolean")
      throw new Error("INVALID_PROVIDER_DAY");
    const actual = persianDateParts(row.date);
    const expectedShamsi = `${year}/${String(month).padStart(2, "0")}/${String(actual.day).padStart(2, "0")}`;
    if (actual.year !== year || actual.month !== month || row.shamsiDate !== expectedShamsi || seen.has(row.date))
      throw new Error("PROVIDER_DATE_MISMATCH");
    seen.add(row.date);
    const title = row.holidayDescription ?? row.holidayDesription;
    if (title !== null && title !== undefined && typeof title !== "string")
      throw new Error("INVALID_PROVIDER_DESCRIPTION");
    return {
      date: row.date,
      shamsiDate: row.shamsiDate,
      isHoliday: row.isHoliday,
      description: typeof title === "string" ? title.trim().slice(0, 300) || null : null,
    };
  });
}

async function loadMonth(year: number, month: number): Promise<OfficialCalendarDay[]> {
  const key = `${year}-${String(month).padStart(2, "0")}`;
  const cached = months.get(key);
  if (cached && Date.now() - cached.fetchedAt < cacheDurationMs) return cached.days;
  const active = pending.get(key);
  if (active) return active;
  const request = (async () => {
    try {
      const response = await fetch(`${sourceBase}/${year}/${String(month).padStart(2, "0")}`, {
        headers: { Accept: "application/json" },
        next: { revalidate: 21600 },
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error(`PROVIDER_HTTP_${response.status}`);
      const body = await response.text();
      if (body.length > 100_000) throw new Error("PROVIDER_RESPONSE_TOO_LARGE");
      const days = normalizeProviderMonth(JSON.parse(body) as unknown, year, month);
      months.set(key, { days, fetchedAt: Date.now() });
      if (months.size > 96) months.delete(months.keys().next().value!);
      return days;
    } catch (error) {
      if (cached && Date.now() - cached.fetchedAt < staleLimitMs) return cached.days;
      throw error;
    } finally {
      pending.delete(key);
    }
  })();
  pending.set(key, request);
  return request;
}

export async function listOfficialCalendarDays(from: string, through: string): Promise<OfficialCalendarDay[]> {
  if (!validDateOnly(from) || !validDateOnly(through) || from > through ||
    (Date.parse(`${through}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000 >= 42)
    throw new Error("INVALID_RANGE");
  const wanted: { year: number; month: number }[] = [];
  let date = from;
  while (date <= through) {
    const { year, month } = persianDateParts(date);
    if (year < 1347 || year > 1600) throw new Error("UNSUPPORTED_YEAR");
    wanted.push({ year, month });
    date = dateMinusDays(calendarMonthRange(date, "fa").through, -1);
  }
  const results = await Promise.all(wanted.map(({ year, month }) => loadMonth(year, month)));
  return results.flat().filter((day) => day.date >= from && day.date <= through)
    .sort((a, b) => a.date.localeCompare(b.date));
}
