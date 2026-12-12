import { dateMinusDays, validDateOnly, weekday } from "./local-date";

export type CalendarKind = "gregorian" | "persian";
export type RecurrenceRule = { startDate: string; calendar: CalendarKind; frequency: "daily" | "weekly" | "monthly" | "yearly";
  interval: number; weekdays: number[]; monthEndPolicy: "skip" | "last-day"; untilDate: string | null };

const persian = new Intl.DateTimeFormat("en-US-u-ca-persian", { timeZone: "UTC", year: "numeric", month: "numeric", day: "numeric" });
export function calendarParts(date: string, calendar: CalendarKind) {
  if (!validDateOnly(date)) throw new Error("INVALID_DATE");
  if (calendar === "gregorian") {
    const [year, month, day] = date.split("-").map(Number);
    return { year, month, day };
  }
  const parts = Object.fromEntries(persian.formatToParts(new Date(`${date}T12:00:00.000Z`)).map((item) => [item.type, item.value]));
  return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day) };
}

function lastCalendarDay(date: string, calendar: CalendarKind) {
  const next = dateMinusDays(date, -1);
  const a = calendarParts(date, calendar);
  const b = calendarParts(next, calendar);
  return a.year !== b.year || a.month !== b.month;
}

function dayDifference(a: string, b: string) {
  return Math.round((Date.parse(`${b}T00:00:00.000Z`) - Date.parse(`${a}T00:00:00.000Z`)) / 86400000);
}

/** Generate a bounded set of local dates; the caller owns the time-zone conversion. */
export function occurrencesBetween(rule: RecurrenceRule, from: string, through: string): string[] {
  if (![rule.startDate, from, through].every(validDateOnly) || (rule.untilDate && !validDateOnly(rule.untilDate))) throw new Error("INVALID_DATE");
  if (!Number.isInteger(rule.interval) || rule.interval < 1 || rule.interval > 12) throw new Error("INVALID_INTERVAL");
  if (from > through || dayDifference(from, through) > 180) throw new Error("WINDOW_TOO_LARGE");
  const anchor = calendarParts(rule.startDate, rule.calendar);
  const start = from > rule.startDate ? from : rule.startDate;
  const end = rule.untilDate && rule.untilDate < through ? rule.untilDate : through;
  const result: string[] = [];
  for (let date = start; date <= end; date = dateMinusDays(date, -1)) {
    const parts = calendarParts(date, rule.calendar);
    const diff = dayDifference(rule.startDate, date);
    let matches = false;
    if (rule.frequency === "daily") matches = diff % rule.interval === 0;
    if (rule.frequency === "weekly") matches = Math.floor(diff / 7) % rule.interval === 0 &&
      (rule.weekdays.length ? rule.weekdays.includes(weekday(date)) : weekday(date) === weekday(rule.startDate));
    if (rule.frequency === "monthly") {
      const monthDiff = (parts.year - anchor.year) * 12 + parts.month - anchor.month;
      matches = monthDiff >= 0 && monthDiff % rule.interval === 0 &&
        (parts.day === anchor.day || rule.monthEndPolicy === "last-day" && parts.day < anchor.day && lastCalendarDay(date, rule.calendar));
    }
    if (rule.frequency === "yearly") matches = (parts.year - anchor.year) % rule.interval === 0 &&
      parts.month === anchor.month && (parts.day === anchor.day || rule.monthEndPolicy === "last-day" &&
      parts.day < anchor.day && lastCalendarDay(date, rule.calendar));
    if (matches) result.push(date);
  }
  return result;
}

const zoneFormatters = new Map<string, Intl.DateTimeFormat>();
function zoneParts(instant: Date, timezone: string) {
  let formatter = zoneFormatters.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    zoneFormatters.set(timezone, formatter);
  }
  const parts = Object.fromEntries(formatter.formatToParts(instant).map((part) => [part.type, part.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

/** Ambiguous fall-back times choose the earlier instant; spring gaps advance to the first valid minute. */
export function resolveLocalDateTime(date: string, time: string, timezone: string): { instant: Date; adjusted: boolean; ambiguous: boolean } {
  if (!validDateOnly(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error("INVALID_LOCAL_TIME");
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const naive = Date.UTC(year, month - 1, day, hour, minute);
  const offsets = new Set<number>();
  for (const sample of [naive - 36 * 3600000, naive, naive + 36 * 3600000]) {
    const local = zoneParts(new Date(sample), timezone);
    const [y, m, d] = local.date.split("-").map(Number);
    const [h, min] = local.time.split(":").map(Number);
    offsets.add(Date.UTC(y, m - 1, d, h, min) - sample);
  }
  const candidates = [...offsets].map((offset) => naive - offset);
  const matches = candidates.filter((candidate) => { const local = zoneParts(new Date(candidate), timezone); return local.date === date && local.time === time; }).sort((a, b) => a - b);
  if (matches.length) return { instant: new Date(matches[0]), adjusted: false, ambiguous: matches.length > 1 };
  const from = Math.min(...candidates) - 3 * 3600000;
  const to = Math.max(...candidates) + 3 * 3600000;
  for (let candidate = from; candidate <= to; candidate += 60000) {
    const local = zoneParts(new Date(candidate), timezone);
    if (local.date === date && local.time >= time) return { instant: new Date(candidate), adjusted: true, ambiguous: false };
  }
  throw new Error("LOCAL_TIME_UNRESOLVABLE");
}
