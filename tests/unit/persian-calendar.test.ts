import { describe, expect, it, vi } from "vitest";
import { dateMinusDays } from "@/src/core/time/local-date";
import { calendarGridDates, calendarMonthRange, persianDateParts, shiftCalendarDate } from "@/src/modules/calendar/calendar-grid";
import { listOfficialCalendarDays, normalizeProviderMonth } from "@/src/modules/calendar/persian-calendar";

const monthRows = Array.from({ length: 31 }, (_, index) => ({
  date: dateMinusDays("2026-03-21", -index),
  shamsiDate: `1405/01/${String(index + 1).padStart(2, "0")}`,
  isHoliday: index < 4,
  holidayDesription: index === 0 ? "عید سعید فطر" : index < 4 ? "عید نوروز" : null,
}));

describe("Persian calendar source and month boundaries", () => {
  it("keeps Nowruz inside the Persian month and moves to the adjacent Persian month", () => {
    expect(persianDateParts("2026-03-21")).toEqual({ year: 1405, month: 1, day: 1 });
    expect(calendarMonthRange("2026-03-21", "fa")).toEqual({ from: "2026-03-21", through: "2026-04-20" });
    expect(calendarGridDates("2026-03-21", "fa").dates).toHaveLength(35);
    expect(calendarGridDates("2026-03-21", "fa").from).toBe("2026-03-21");
    expect(persianDateParts(shiftCalendarDate("2026-03-31", "month", 1, "fa")))
      .toEqual({ year: 1405, month: 2, day: 11 });
    expect(calendarMonthRange("2026-03-21", "en")).toEqual({ from: "2026-03-01", through: "2026-03-31" });
  });

  it("accepts the provider's misspelled field while checking Gregorian and Shamsi dates", () => {
    const days = normalizeProviderMonth({ data: monthRows }, 1405, 1);
    expect(days[0]).toEqual({ date: "2026-03-21", shamsiDate: "1405/01/01", isHoliday: true,
      description: "عید سعید فطر" });
    expect(days[4].description).toBeNull();
    expect(() => normalizeProviderMonth({ data: [{ ...monthRows[0], date: "2026-03-22" }, ...monthRows.slice(1)] }, 1405, 1))
      .toThrow("PROVIDER_DATE_MISMATCH");
  });

  it("requests only the needed source month and filters its days to the selected range", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: monthRows }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const days = await listOfficialCalendarDays("2026-03-21", "2026-03-25");
      expect(days).toHaveLength(5);
      expect(fetchMock).toHaveBeenCalledOnce();
      expect(fetchMock.mock.calls[0][0]).toBe("https://api.persian-calendar.ir/api/v1/calendar/get-month/1405/01");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
