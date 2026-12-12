"use client";

import { toastFetch } from "@/src/components/ui/toast";


import { GlassSelect } from "@/src/components/ui/GlassSelect";
import { GlassDateInput, GlassTimeInput } from "@/src/components/ui/GlassTemporalInput";
import { newOperationId } from "@/src/core/ids/operation-id";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { Locale } from "@/src/i18n/text";
import { dateMinusDays, localDate } from "@/src/core/time/local-date";
import { useHydrated } from "@/src/components/ui/useHydrated";
import { calendarGridDates, calendarMonthRange, shiftCalendarDate } from "@/src/modules/calendar/calendar-grid";
import type { OfficialCalendarDay } from "@/src/modules/calendar/persian-calendar";

type CalendarItem = {
  id: string;
  sourceType: "event" | "occurrence" | "task";
  sourceId: string;
  date: string;
  title: string;
  allDay: boolean;
  startAt: string | null;
  href: string;
};
type View = "day" | "week" | "month";
const faDateFormatter = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { timeZone: "UTC", dateStyle: "medium" });
const enDateFormatter = new Intl.DateTimeFormat("en-US-u-ca-gregory", { timeZone: "UTC", dateStyle: "medium" });
const faDayFormatter = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { timeZone: "UTC", day: "numeric" });
const enDayFormatter = new Intl.DateTimeFormat("en-US-u-ca-gregory", { timeZone: "UTC", day: "numeric" });
const faMonthFormatter = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { timeZone: "UTC", month: "long", year: "numeric" });
const enMonthFormatter = new Intl.DateTimeFormat("en-US-u-ca-gregory", { timeZone: "UTC", month: "long", year: "numeric" });
function range(date: string, view: View, locale: Locale) {
  if (view === "day") return { from: date, through: date };
  const parsed = new Date(`${date}T12:00:00.000Z`);
  if (view === "week") {
    const weekday = parsed.getUTCDay();
    const offset = locale === "fa" ? (weekday + 1) % 7 : weekday;
    return {
      from: dateMinusDays(date, offset),
      through: dateMinusDays(date, offset - 6),
    };
  }
  return calendarMonthRange(date, locale);
}
function labels(date: string) {
  const value = new Date(`${date}T12:00:00.000Z`);
  return {
    fa: faDateFormatter.format(value),
    en: enDateFormatter.format(value),
  };
}

export function CalendarBoard({
  locale,
  today,
  timezone,
  initial,
}: {
  locale: Locale;
  today: string;
  timezone: string;
  initial: CalendarItem[];
}) {
  const fa = locale === "fa";
  const ready = useHydrated();
  const [selected, setSelected] = useState(today);
  const [view, setView] = useState<View>("day");
  const [items, setItems] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [allDay, setAllDay] = useState(true);
  const [recurrence, setRecurrence] = useState("none");
  const [holidayResult, setHolidayResult] = useState<{ key: string; days: OfficialCalendarDay[] } | null>(null);
  const [holidayError, setHolidayError] = useState<string | null>(null);
  const [holidayRetry, setHolidayRetry] = useState(0);
  const grid = useMemo(() => calendarGridDates(selected, locale), [selected, locale]);
  const holidayKey = `${grid.from}:${grid.through}`;
  const dates = useMemo(
    () => range(selected, view, locale),
    [selected, view, locale],
  );
  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const response = await toastFetch(
          `/api/calendar?from=${grid.from}&through=${grid.through}&locale=${locale}`,
          { signal: controller.signal },
        );
        if (!response.ok) throw new Error();
        setItems((await response.json()).items);
        setError("");
      } catch {
        if (!controller.signal.aborted)
          setError(fa ? "تقویم بارگذاری نشد." : "Could not load calendar.");
      }
    };
    void load();
    return () => controller.abort();
  }, [grid.from, grid.through, locale, fa]);
  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const response = await toastFetch(`/api/calendar/holidays?from=${grid.from}&through=${grid.through}`,
          { signal: controller.signal });
        if (!response.ok) throw new Error();
        const body = await response.json() as { days: OfficialCalendarDay[] };
        if (!Array.isArray(body.days)) throw new Error();
        setHolidayResult({ key: holidayKey, days: body.days });
        setHolidayError(null);
      } catch {
        if (!controller.signal.aborted) setHolidayError(holidayKey);
      }
    };
    void load();
    return () => controller.abort();
  }, [grid.from, grid.through, holidayKey, holidayRetry]);
  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = event.currentTarget;
    const data = new FormData(form);
    const payload = {
      title: data.get("title"),
      allDay,
      startDate: data.get("startDate"),
      endDate: data.get("endDate") || null,
      localTime: allDay ? null : data.get("localTime"),
      durationMinutes: allDay ? null : Number(data.get("durationMinutes")),
      timezone,
      recurrence:
        recurrence === "none"
          ? null
          : {
              calendar: data.get("calendar"),
              frequency: recurrence,
              interval: 1,
              weekdays: [],
              monthEndPolicy: data.get("monthEndPolicy"),
              untilDate: data.get("untilDate") || null,
            },
      operationId: newOperationId(),
    };
    try {
      const response = await toastFetch("/api/calendar/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) throw new Error();
      form.reset();
      setRecurrence("none");
      setAllDay(true);
      const refresh = await toastFetch(
        `/api/calendar?from=${grid.from}&through=${grid.through}&locale=${locale}`,
      );
      if (refresh.ok) setItems((await refresh.json()).items);
    } catch {
      setError(
        fa
          ? "رویداد ذخیره نشد. زمان و تاریخ را بررسی کنید."
          : "Could not save event. Check its time and date.",
      );
    } finally {
      setBusy(false);
    }
  }
  const grouped = new Map<string, CalendarItem[]>();
  for (const item of items.filter((value) => value.date >= dates.from && value.date <= dates.through))
    grouped.set(item.date, [...(grouped.get(item.date) || []), item]);
  const itemDates = new Set(items.map((item) => item.date));
  const selectedItems = items.filter((item) => item.date === selected);
  const holidayDays = holidayResult?.key === holidayKey ? holidayResult.days : [];
  const holidaysByDate = new Map(holidayDays.map((day) => [day.date, day]));
  const selectedHoliday = holidaysByDate.get(selected);
  const holidayLoading = holidayResult?.key !== holidayKey && holidayError !== holidayKey;
  const primaryDay = fa ? faDayFormatter : enDayFormatter;
  const secondaryDay = fa ? enDayFormatter : faDayFormatter;
  const monthTitle = (fa ? faMonthFormatter : enMonthFormatter).format(new Date(`${selected}T12:00:00Z`));
  const weekdayLabels = fa ? ["ش", "ی", "د", "س", "چ", "پ", "ج"] : ["S", "M", "T", "W", "T", "F", "S"];
  return (
    <div className="page-stack">
      <section className="content-card glass-panel module-section">
        <div className="calendar-month-heading">
          <div>
            <small>{fa ? "تقویم شمسی" : "Calendar month"}</small>
            <h2>{monthTitle}</h2>
          </div>
          <div className="calendar-month-nav" role="group" aria-label={fa ? "جابه‌جایی ماه" : "Change month"}>
            <button type="button" className="secondary-button" disabled={!ready}
              onClick={() => setSelected((value) => shiftCalendarDate(value, "month", -1, locale))}
              aria-label={fa ? "ماه قبل" : "Previous month"}>{fa ? "→" : "←"}</button>
            <button type="button" className="secondary-button" disabled={!ready}
              onClick={() => setSelected((value) => shiftCalendarDate(value, "month", 1, locale))}
              aria-label={fa ? "ماه بعد" : "Next month"}>{fa ? "←" : "→"}</button>
          </div>
        </div>
        <div className="calendar-date-grid" role="group" aria-label={fa ? "روزهای تقویم" : "Calendar days"}>
          {weekdayLabels.map((label, index) => <span className="calendar-weekday" key={index} aria-hidden="true">{label}</span>)}
          {grid.dates.map((date) => {
            const day = holidaysByDate.get(date);
            const dateLabel = fa ? labels(date).fa : labels(date).en;
            const currentMonth = date >= grid.month.from && date <= grid.month.through;
            return <button type="button" key={date} data-date={date}
              className={["calendar-day", date === selected && "selected", date === today && "today",
                !currentMonth && "outside", day?.isHoliday && "holiday", day?.description && "occasion",
                itemDates.has(date) && "has-plan"].filter(Boolean).join(" ")}
              aria-pressed={date === selected} aria-current={date === today ? "date" : undefined}
              aria-label={`${dateLabel}${day?.description ? `، ${day.description}` : ""}`}
              title={day?.description || undefined} disabled={!ready} onClick={() => {
                setSelected(date);
                requestAnimationFrame(() => document.getElementById("calendar-selected-details")?.scrollIntoView({
                  behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
                  block: "center",
                }));
              }}>
              <span className="calendar-day-number">{primaryDay.format(new Date(`${date}T12:00:00Z`))}</span>
              <small>{secondaryDay.format(new Date(`${date}T12:00:00Z`))}</small>
              <span className="calendar-day-dots" aria-hidden="true">
                {day?.isHoliday || day?.description ? <i className="calendar-official-dot" /> : null}
                {itemDates.has(date) ? <i className="calendar-plan-dot" /> : null}
              </span>
            </button>;
          })}
        </div>
        <div className="calendar-selected-details" id="calendar-selected-details" aria-live="polite">
          <div className="calendar-selected-heading">
            <h3>{fa ? "مناسبت این روز" : "Official occasion"}</h3>
            {selectedHoliday?.isHoliday && holidayError !== holidayKey &&
              <span className="calendar-holiday-badge">{fa ? "تعطیل رسمی" : "Public holiday"}</span>}
          </div>
          <small>{labels(selected).fa} · {labels(selected).en} · {timezone}</small>
          {holidayLoading ? <p role="status">{fa ? "در حال دریافت مناسبت‌ها…" : "Loading occasions…"}</p>
            : holidayError === holidayKey ? <div className="calendar-provider-error" role="alert">
              <span>{fa ? "مناسبت‌ها فعلاً در دسترس نیستند؛ برنامه‌های شما همچنان نمایش داده می‌شوند." :
                "Official occasions are unavailable; your schedule is still shown."}</span>
              <button type="button" className="secondary-button" onClick={() => {
                setHolidayError(null); setHolidayRetry((value) => value + 1);
              }}>{fa ? "تلاش دوباره" : "Retry"}</button>
            </div>
              : selectedHoliday?.description ? <p className="calendar-occasion-text" lang="fa" dir="rtl">{selectedHoliday.description}</p>
                : selectedHoliday?.isHoliday ? <p>{fa ? "تعطیل رسمی" : "Public holiday"}</p>
                  : <p>{fa ? "در داده‌های این منبع مناسبتی برای این روز ثبت نشده است." :
                    "This source lists no occasion for this date."}</p>}
          <small>{fa ? "منبع: " : "Source: "}<a href="https://persian-calendar.ir/" target="_blank" rel="noopener noreferrer">
            {fa ? "تقویم فارسی" : "Persian Calendar"}</a></small>
          {selectedItems.length > 0 && <div className="calendar-selected-plans">
            <strong>{fa ? "برنامه‌های این روز" : "Plans for this day"}</strong>
            <div className="calendar-selected-plan-list">
              {selectedItems.map((item) => <Link href={item.href} key={`${item.sourceType}:${item.id}`}>
                <span>{item.title}</span><span aria-hidden="true">↗</span>
              </Link>)}
            </div>
          </div>}
        </div>
        <div className="module-actions" role="group" aria-label={fa ? "جابجایی تاریخ" : "Change date"}>
          <button type="button" className="secondary-button" disabled={!ready}
            onClick={() => setSelected((value) => shiftCalendarDate(value, view, -1, locale))}>
            {fa ? "قبلی" : "Previous"}
          </button>
          <button type="button" className="secondary-button" disabled={!ready}
            onClick={() => setSelected(localDate(new Date(), timezone))}>
            {fa ? "امروز" : "Today"}
          </button>
          <button type="button" className="secondary-button" disabled={!ready}
            onClick={() => setSelected((value) => shiftCalendarDate(value, view, 1, locale))}>
            {fa ? "بعدی" : "Next"}
          </button>
        </div>
        <div className="module-grid-two">
          <div>
            <label className="field-label" htmlFor="calendar-date">
              {fa ? "تاریخ" : "Date"}
            </label>
            <GlassDateInput
              id="calendar-date"
              type="date"
              value={selected}
              disabled={!ready}
              onChange={(event) => setSelected(event.target.value)}
            />
          </div>
          <div>
            <label className="field-label" htmlFor="calendar-view">
              {fa ? "نما" : "View"}
            </label>
            <GlassSelect
              id="calendar-view"
              value={view}
              disabled={!ready}
              onChange={(event) => setView(event.target.value as View)}
            >
              <option value="day">{fa ? "روز" : "Day"}</option>
              <option value="week">{fa ? "هفته" : "Week"}</option>
              <option value="month">{fa ? "ماه" : "Month"}</option>
            </GlassSelect>
          </div>
        </div>
        <h2>{fa ? "برنامهٔ من" : "My schedule"}</h2>
        {grouped.size ? (
          [...grouped].map(([date, dayItems]) => (
            <div className="module-section" key={date}>
              <h3>
                {fa ? labels(date).fa : labels(date).en}
                <small> · {fa ? labels(date).en : labels(date).fa}</small>
              </h3>
              <div className="item-list">
                {dayItems.map((item) => (
                  <Link
                    className="list-row"
                    href={item.href}
                    key={`${item.sourceType}:${item.id}`}
                  >
                    <span className="row-main">
                      <strong>{item.title}</strong>
                      <small>
                        {item.allDay
                          ? fa
                            ? "تمام روز"
                            : "All day"
                          : item.startAt
                            ? new Date(item.startAt).toLocaleTimeString(
                                fa ? "fa-IR" : "en-US",
                                {
                                  timeZone: timezone,
                                  hour: "2-digit",
                                  minute: "2-digit",
                                },
                              )
                            : ""}
                      </small>
                    </span>
                    <span className="row-arrow">{item.sourceType}</span>
                  </Link>
                ))}
              </div>
            </div>
          ))
        ) : (
          <p className="empty-message">
            {fa
              ? "در این بازه برنامه‌ای نیست. رویداد جدید اضافه کنید."
              : "Nothing scheduled here. Add an event."}
          </p>
        )}
      </section>
      <section className="content-card glass-panel module-section">
        <h2>{fa ? "رویداد جدید" : "New event"}</h2>
        <form className="module-form" onSubmit={create}>
          <label className="field-label" htmlFor="event-title">
            {fa ? "عنوان" : "Title"}
          </label>
          <input
            id="event-title"
            name="title"
            required
            minLength={2}
            maxLength={200}
          />
          <label className="quality-check">
            <input
              type="checkbox"
              checked={allDay}
              onChange={(event) => setAllDay(event.target.checked)}
            />
            {fa ? "تمام روز" : "All day"}
          </label>
          <div className="module-grid-two">
            <div>
              <label className="field-label" htmlFor="event-start">
                {fa ? "تاریخ شروع" : "Start date"}
              </label>
              <GlassDateInput
                id="event-start"
                name="startDate"
                type="date"
                defaultValue={selected}
                required
              />
            </div>
            <div>
              <label className="field-label" htmlFor="event-end">
                {fa ? "پایان، اختیاری" : "End date, optional"}
              </label>
              <GlassDateInput id="event-end" name="endDate" type="date" />
            </div>
          </div>
          {!allDay && (
            <div className="module-grid-two">
              <div>
                <label className="field-label" htmlFor="event-time">
                  {fa ? "ساعت محلی" : "Local time"}
                </label>
                <GlassTimeInput id="event-time" name="localTime" type="time" required />
              </div>
              <div>
                <label className="field-label" htmlFor="event-duration">
                  {fa ? "دقیقه" : "Minutes"}
                </label>
                <input
                  id="event-duration"
                  name="durationMinutes"
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max="10080"
                  defaultValue="60"
                  required
                />
              </div>
            </div>
          )}
          <label className="field-label" htmlFor="event-repeat">
            {fa ? "تکرار" : "Repeat"}
          </label>
          <GlassSelect
            id="event-repeat"
            value={recurrence}
            onChange={(event) => setRecurrence(event.target.value)}
          >
            <option value="none">{fa ? "بدون تکرار" : "None"}</option>
            <option value="daily">{fa ? "روزانه" : "Daily"}</option>
            <option value="weekly">{fa ? "هفتگی" : "Weekly"}</option>
            <option value="monthly">{fa ? "ماهانه" : "Monthly"}</option>
            <option value="yearly">{fa ? "سالانه" : "Yearly"}</option>
          </GlassSelect>
          {recurrence !== "none" && (
            <>
              <div className="module-grid-two">
                <div>
                  <label className="field-label" htmlFor="event-calendar">
                    {fa ? "تقویم تکرار" : "Repeat calendar"}
                  </label>
                  <GlassSelect id="event-calendar" name="calendar">
                    <option value="persian">{fa ? "شمسی" : "Persian"}</option>
                    <option value="gregorian">
                      {fa ? "میلادی" : "Gregorian"}
                    </option>
                  </GlassSelect>
                </div>
                <div>
                  <label className="field-label" htmlFor="event-month-end">
                    {fa ? "روز ناموجود ماه" : "Missing month day"}
                  </label>
                  <GlassSelect id="event-month-end" name="monthEndPolicy">
                    <option value="skip">{fa ? "رد شود" : "Skip"}</option>
                    <option value="last-day">
                      {fa ? "آخر ماه" : "Last day"}
                    </option>
                  </GlassSelect>
                </div>
              </div>
              <label className="field-label" htmlFor="event-until">
                {fa ? "تا تاریخ، اختیاری" : "Until date, optional"}
              </label>
              <GlassDateInput id="event-until" name="untilDate" type="date" />
            </>
          )}
          <button className="primary-button" type="submit" disabled={busy}>
            {fa ? "افزودن رویداد" : "Add event"}
          </button>
        </form>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
      </section>
    </div>
  );
}
