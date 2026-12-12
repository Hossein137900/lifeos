import { describe, expect, it } from "vitest";
import { calendarParts, occurrencesBetween, resolveLocalDateTime } from "../../src/core/time/recurrence";

describe("calendar and local time rules", () => {
  it("generates Gregorian month-end occurrences without duplicates", () => {
    const base = { startDate: "2027-01-31", calendar: "gregorian" as const, frequency: "monthly" as const,
      interval: 1, weekdays: [], untilDate: null };
    expect(occurrencesBetween({ ...base, monthEndPolicy: "last-day" }, "2027-01-01", "2027-03-31"))
      .toEqual(["2027-01-31", "2027-02-28", "2027-03-31"]);
    expect(occurrencesBetween({ ...base, monthEndPolicy: "skip" }, "2027-01-01", "2027-03-31"))
      .toEqual(["2027-01-31", "2027-03-31"]);
  });
  it("uses the Persian calendar for monthly dates", () => {
    expect(calendarParts("2026-03-21", "persian")).toEqual({ year: 1405, month: 1, day: 1 });
    expect(occurrencesBetween({ startDate: "2026-03-21", calendar: "persian", frequency: "monthly", interval: 1,
      weekdays: [], monthEndPolicy: "skip", untilDate: null }, "2026-03-21", "2026-05-22"))
      .toEqual(["2026-03-21", "2026-04-21", "2026-05-22"]);
  });
  it("chooses earlier overlap and advances through DST gap", () => {
    const gap = resolveLocalDateTime("2026-03-08", "02:30", "America/New_York");
    expect(gap.adjusted).toBe(true);
    expect(gap.instant.toISOString()).toBe("2026-03-08T07:00:00.000Z");
    const overlap = resolveLocalDateTime("2026-11-01", "01:30", "America/New_York");
    expect(overlap.ambiguous).toBe(true);
    expect(overlap.instant.toISOString()).toBe("2026-11-01T05:30:00.000Z");
  });
});
