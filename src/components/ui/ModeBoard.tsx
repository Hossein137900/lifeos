"use client";

import { toastFetch } from "@/src/components/ui/toast";


import { GlassSelect } from "@/src/components/ui/GlassSelect";
import { GlassTimeInput } from "@/src/components/ui/GlassTemporalInput";
import { newOperationId } from "@/src/core/ids/operation-id";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Locale } from "@/src/i18n/text";
import type { Mode } from "@/src/modules/modes/service";
import { themeIds } from "@/src/design/themes";
import { widgetIds, type WidgetId } from "@/src/modules/dashboard/widgets";
import { modules } from "@/src/core/modules/registry";
import { useHydrated } from "@/src/components/ui/useHydrated";

type ModeSchedule = { id: string; modeId: string; localTime: string; weekdays: number[];
  timezone: string; enabled: boolean; nextRunAt: string; lastRunAt: string | null;
  lastError: string | null; version: number };
type Overview = { activeModeId: string; modes: Mode[]; schedules: ModeSchedule[] };
const weekdayNames = [
  { day: 6, fa: "شنبه", en: "Saturday" }, { day: 0, fa: "یکشنبه", en: "Sunday" },
  { day: 1, fa: "دوشنبه", en: "Monday" }, { day: 2, fa: "سه‌شنبه", en: "Tuesday" },
  { day: 3, fa: "چهارشنبه", en: "Wednesday" }, { day: 4, fa: "پنجشنبه", en: "Thursday" },
  { day: 5, fa: "جمعه", en: "Friday" },
];
const widgetNames: Record<WidgetId, { fa: string; en: string }> = {
  today: { fa: "کارهای امروز", en: "Today's tasks" },
  next: { fa: "رویداد بعدی", en: "Next event" },
  weather: { fa: "آب‌وهوا", en: "Weather" },
  market: { fa: "بازار", en: "Market" },
  budget: { fa: "بودجه", en: "Budget" },
  habits: { fa: "عادت‌ها", en: "Habits" },
  reading: { fa: "ادامهٔ مطالعه", en: "Continue reading" },
};
export function ModeBoard({
  locale,
  initial,
}: {
  locale: Locale;
  initial: Overview;
}) {
  const fa = locale === "fa";
  const ready = useHydrated();
  const router = useRouter();
  const [overview, setOverview] = useState(initial);
  const [name, setName] = useState("");
  const [themeId, setThemeId] = useState<string>("obsidian");
  const [widgets, setWidgets] = useState<WidgetId[]>(["today"]);
  const [shortcuts, setShortcuts] = useState<string[]>(["F06"]);
  const [policy, setPolicy] = useState<"normal" | "quiet">("normal");
  const [scheduleModeId, setScheduleModeId] = useState("work");
  const [scheduleTime, setScheduleTime] = useState("09:00");
  const [scheduleWeekdays, setScheduleWeekdays] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function reload(refreshShell = false) {
    const response = await toastFetch("/api/modes", { cache: "no-store" });
    if (!response.ok) throw new Error("REFRESH_FAILED");
    setOverview(await response.json());
    if (refreshShell) router.refresh();
  }
  async function submit(url: string, method: string, value: unknown, refreshShell = false) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await toastFetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(value),
      });
      if (!response.ok)
        throw new Error((await response.json()).error ?? "SAVE_FAILED");
      await reload(refreshShell);
      setNotice(fa ? "ذخیره شد." : "Saved.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "SAVE_FAILED");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="page-stack">
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      <section className="content-card glass-panel module-section">
        <h2>{fa ? "حالت‌های آماده" : "Ready modes"}</h2>
        <p>
          {fa
            ? "فعال‌کردن حالت فقط نمایش، تم و میانبرها را تغییر می‌دهد؛ داده‌ها جابه‌جا نمی‌شوند."
            : "Activating a mode changes the layout, theme and shortcuts while keeping your data in place."}
        </p>
        <div className="item-list">
          {overview.modes.map((item) => (
            <div className="list-row" key={item.id}>
              <span className="row-main">
                <strong>{fa ? item.nameFa : item.nameEn}</strong>
                <small>
                  {item.themeId} ·{" "}
                  {item.notificationPolicy === "quiet"
                    ? fa
                      ? "اعلان آرام"
                      : "Quiet"
                    : fa
                      ? "اعلان عادی"
                      : "Normal"}
                </small>
              </span>
              <button
                className="secondary-button"
                type="button"
                disabled={busy || !ready || overview.activeModeId === item.id}
                onClick={() =>
                  void submit(`/api/modes/${item.id}`, "PATCH", {
                    action: "activate",
                    operationId: newOperationId(),
                  }, true)
                }
              >
                {overview.activeModeId === item.id
                  ? fa
                    ? "فعال"
                    : "Active"
                  : fa
                    ? "فعال‌سازی"
                    : "Activate"}
              </button>
              {item.custom && (
                <button
                  className="secondary-button"
                  type="button"
                  disabled={busy || !ready}
                  onClick={() =>
                    void submit(`/api/modes/${item.id}`, "PATCH", {
                      action: "delete",
                      expectedVersion: item.version,
                      operationId: newOperationId(),
                    })
                  }
                >
                  {fa ? "حذف" : "Delete"}
                </button>
              )}
            </div>
          ))}
        </div>
      </section>
      <section className="content-card glass-panel module-section">
        <h2>{fa ? "زمان‌بندی حالت‌ها" : "Mode schedules"}</h2>
        <p>{fa ? "در ساعت و روزهای انتخابی، worker حالت را با منطقهٔ زمانی ذخیره‌شده فعال می‌کند. انتخاب نکردن روز یعنی هر روز."
          : "The worker activates a mode at the selected local time and days. Leave days unselected for every day."}</p>
        <div className="module-form">
          <label className="field-label" htmlFor="mode-schedule-mode">{fa ? "حالت" : "Mode"}</label>
          <GlassSelect id="mode-schedule-mode" value={scheduleModeId} disabled={!ready || busy}
            onChange={(event) => setScheduleModeId(event.target.value)}>
            {overview.modes.map((item) => <option value={item.id} key={item.id}>
              {fa ? item.nameFa : item.nameEn}</option>)}
          </GlassSelect>
          <label className="field-label" htmlFor="mode-schedule-time">{fa ? "ساعت محلی" : "Local time"}</label>
          <GlassTimeInput id="mode-schedule-time" type="time" required value={scheduleTime} disabled={!ready || busy}
            onChange={(event) => setScheduleTime(event.target.value)} />
          <span>{fa ? "روزهای تکرار" : "Repeat days"}</span>
          <div className="module-actions">{weekdayNames.map((day) => <label key={day.day}>
            <input type="checkbox" checked={scheduleWeekdays.includes(day.day)} disabled={!ready || busy}
              onChange={(event) => setScheduleWeekdays((current) => event.target.checked
                ? [...current, day.day] : current.filter((value) => value !== day.day))} />
            {day[locale]}
          </label>)}</div>
          <button className="primary-button" type="button" disabled={!ready || busy || !scheduleModeId}
            onClick={() => void submit("/api/modes/schedules", "POST", { modeId: scheduleModeId,
              localTime: scheduleTime, weekdays: scheduleWeekdays,
              operationId: newOperationId() })}>{fa ? "ثبت زمان‌بندی" : "Save schedule"}</button>
        </div>
        {overview.schedules.length ? <div className="item-list">{overview.schedules.map((item) =>
          <div className="list-row" key={item.id}><span className="row-main">
            <strong>{fa ? overview.modes.find((mode) => mode.id === item.modeId)?.nameFa ?? item.modeId
              : overview.modes.find((mode) => mode.id === item.modeId)?.nameEn ?? item.modeId}</strong>
            <small>{item.localTime} · {item.timezone} · {item.weekdays.length
              ? weekdayNames.filter((day) => item.weekdays.includes(day.day)).map((day) => day[locale]).join("، ")
              : fa ? "هر روز" : "Every day"} · {item.enabled ? fa ? "روشن" : "Enabled"
                : fa ? "خاموش" : "Disabled"}</small>
            {item.enabled && <small>{fa ? "اجرای بعدی" : "Next run"}: {new Date(item.nextRunAt)
              .toLocaleString(fa ? "fa-IR" : "en-US")}</small>}
            {item.lastError && <small>{fa ? "خطای آخر" : "Last error"}: {item.lastError}</small>}
          </span><div className="module-actions">
            <button className="secondary-button" type="button" disabled={!ready || busy}
              onClick={() => void submit(`/api/modes/schedules/${item.id}`, "PATCH", {
                action: item.enabled ? "disable" : "enable", expectedVersion: item.version,
                operationId: newOperationId() })}>{item.enabled ? fa ? "خاموش‌کردن" : "Disable"
                  : fa ? "روشن‌کردن" : "Enable"}</button>
            <button className="secondary-button" type="button" disabled={!ready || busy}
              onClick={() => void submit(`/api/modes/schedules/${item.id}`, "PATCH", {
                action: "delete", expectedVersion: item.version, operationId: newOperationId() })}>
              {fa ? "حذف زمان‌بندی" : "Delete schedule"}</button>
          </div></div>)}</div>
          : <p className="empty-message">{fa ? "هنوز زمان‌بندی ندارید." : "No schedules yet."}</p>}
      </section>
      <section className="content-card glass-panel module-section">
        <h2>{fa ? "ساخت حالت شخصی" : "Create a mode"}</h2>
        <div className="module-form">
          <label className="field-label" htmlFor="mode-name">
            {fa ? "نام" : "Name"}
          </label>
          <input
            id="mode-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={40}
          />
          <label className="field-label" htmlFor="mode-theme">
            {fa ? "تم" : "Theme"}
          </label>
          <GlassSelect
            id="mode-theme"
            value={themeId}
            onChange={(event) => setThemeId(event.target.value)}
          >
            {themeIds.map((id) => (
              <option value={id} key={id}>
                {id}
              </option>
            ))}
          </GlassSelect>
          <label className="field-label" htmlFor="mode-policy">
            {fa ? "سیاست اعلان داخلی" : "Internal notification policy"}
          </label>
          <GlassSelect
            id="mode-policy"
            value={policy}
            onChange={(event) =>
              setPolicy(event.target.value as "normal" | "quiet")
            }
          >
            <option value="normal">{fa ? "عادی" : "Normal"}</option>
            <option value="quiet">{fa ? "آرام" : "Quiet"}</option>
          </GlassSelect>
          <h3>{fa ? "ویجت‌ها" : "Widgets"}</h3>
          <div className="module-actions">
            {widgetIds.map((id) => (
              <label key={id}>
                <input
                  type="checkbox"
                  checked={widgets.includes(id)}
                  onChange={(event) =>
                    setWidgets((value) =>
                      event.target.checked
                        ? [...value, id]
                        : value.filter((current) => current !== id),
                    )
                  }
                />
                {widgetNames[id][locale]}
              </label>
            ))}
          </div>
          <h3>{fa ? "میانبرها" : "Shortcuts"}</h3>
          <div className="module-actions">
            {modules
              .filter((item) => item.route !== null)
              .map((item) => (
                <label key={item.id}>
                  <input
                    type="checkbox"
                    checked={shortcuts.includes(item.id)}
                    onChange={(event) =>
                      setShortcuts((value) =>
                        event.target.checked
                          ? [...value, item.id]
                          : value.filter((id) => id !== item.id),
                      )
                    }
                  />
                  {item[locale]}
                </label>
              ))}
          </div>
          <button
            className="primary-button"
            type="button"
            disabled={busy || name.trim().length < 2 || shortcuts.length > 6}
            onClick={() =>
              void submit("/api/modes", "POST", {
                name,
                themeId,
                widgets: widgets.map((id) => ({
                  id,
                  size: id === "today" || id === "reading" ? "wide" : "small",
                })),
                shortcuts,
                notificationPolicy: policy,
                operationId: newOperationId(),
              })
            }
          >
            {fa ? "ساخت حالت" : "Create mode"}
          </button>
        </div>
      </section>
    </div>
  );
}
