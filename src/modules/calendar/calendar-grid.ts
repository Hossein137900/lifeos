import type { Locale } from "@/src/i18n/text";
import { dateMinusDays, weekday } from "@/src/core/time/local-date";

type View = "day" | "week" | "month";

const persianPartsFormatter = new Intl.DateTimeFormat("en-US-u-ca-persian", {
  timeZone: "UTC", year: "numeric", month: "numeric", day: "numeric",
});

export function persianDateParts(date: string): { year: number; month: number; day: number } {
  const parts = persianPartsFormatter.formatToParts(new Date(`${date}T12:00:00.000Z`));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return { year: Number(values.year), month: Number(values.month), day: Number(values.day) };
}

export function calendarMonthRange(date: string, locale: Locale): { from: string; through: string } {
  if (locale === "en") {
    const [year, month] = date.split("-").map(Number);
    return {
      from: new Date(Date.UTC(year, month - 1, 1)).toISOString().slice(0, 10),
      through: new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10),
    };
  }
  const { year, month } = persianDateParts(date);
  let from = date;
  let through = date;
  while (true) {
    const previous = dateMinusDays(from, 1);
    const parts = persianDateParts(previous);
    if (parts.year !== year || parts.month !== month) break;
    from = previous;
  }
  while (true) {
    const next = dateMinusDays(through, -1);
    const parts = persianDateParts(next);
    if (parts.year !== year || parts.month !== month) break;
    through = next;
  }
  return { from, through };
}

export function calendarGridDates(date: string, locale: Locale) {
  const month = calendarMonthRange(date, locale);
  const offset = locale === "fa" ? (weekday(month.from) + 1) % 7 : weekday(month.from);
  const from = dateMinusDays(month.from, offset);
  const monthLength = Math.round((Date.parse(`${month.through}T00:00:00Z`) - Date.parse(`${month.from}T00:00:00Z`)) / 86400000) + 1;
  const size = Math.ceil((offset + monthLength) / 7) * 7;
  const dates = Array.from({ length: size }, (_, index) => dateMinusDays(from, -index));
  return { month, dates, from, through: dates[dates.length - 1] };
}

export function shiftCalendarDate(date: string, view: View, direction: -1 | 1, locale: Locale = "en"): string {
  if (view !== "month") return dateMinusDays(date, -(view === "week" ? 7 : 1) * direction);
  const current = calendarMonthRange(date, locale);
  const targetAnchor = direction === 1 ? dateMinusDays(current.through, -1) : dateMinusDays(current.from, 1);
  const target = calendarMonthRange(targetAnchor, locale);
  const dayIndex = locale === "fa" ? persianDateParts(date).day - 1 : Number(date.slice(-2)) - 1;
  const targetLength = Math.round((Date.parse(`${target.through}T00:00:00Z`) - Date.parse(`${target.from}T00:00:00Z`)) / 86400000) + 1;
  return dateMinusDays(target.from, -Math.min(dayIndex, targetLength - 1));
}
