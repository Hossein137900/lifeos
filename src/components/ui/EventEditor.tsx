"use client";

import { toastFetch } from "@/src/components/ui/toast";


import { GlassSelect } from "@/src/components/ui/GlassSelect";
import { GlassDateInput, GlassTimeInput } from "@/src/components/ui/GlassTemporalInput";
import { newOperationId } from "@/src/core/ids/operation-id";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Locale } from "@/src/i18n/text";
import { useHydrated } from "@/src/components/ui/useHydrated";

type Rule = { calendar: "persian" | "gregorian"; frequency: "daily" | "weekly" | "monthly" | "yearly";
  interval: number; weekdays: number[]; monthEndPolicy: "skip" | "last-day"; untilDate: string | null };
type Event = { id: string; title: string; allDay: boolean; startDate: string; endDate: string | null;
  localTime: string | null; durationMinutes: number | null; timezone: string; recurrenceId: string | null; version: number };
type Occurrence = { id: string; date: string; title: string; titleOverride: string | null; startAt: string | null;
  status: "scheduled" | "cancelled"; version: number };

export function EventEditor({ locale, initial, initialRule, initialOccurrences }: {
  locale: Locale; initial: Event; initialRule: Rule | null; initialOccurrences: Occurrence[];
}) {
  const fa = locale === "fa";
  const ready = useHydrated();
  const router = useRouter();
  const [event, setEvent] = useState(initial);
  const [allDay, setAllDay] = useState(initial.allDay);
  const [rule, setRule] = useState(initialRule);
  const [occurrences, setOccurrences] = useState(initialOccurrences);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function save(formEvent: React.FormEvent<HTMLFormElement>) {
    formEvent.preventDefault(); setBusy(true); setError(""); setNotice("");
    const data = new FormData(formEvent.currentTarget);
    const frequency = String(data.get("frequency"));
    const payload = { title: data.get("title"), allDay, startDate: data.get("startDate"), endDate: data.get("endDate") || null,
      localTime: allDay ? null : data.get("localTime"), durationMinutes: allDay ? null : Number(data.get("durationMinutes")),
      timezone: event.timezone, recurrence: frequency === "none" ? null : { calendar: data.get("calendar"), frequency,
        interval: Number(data.get("interval")), weekdays: [], monthEndPolicy: data.get("monthEndPolicy"), untilDate: data.get("untilDate") || null },
      expectedVersion: event.version, operationId: newOperationId() };
    try {
      const response = await toastFetch(`/api/calendar/events/${event.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      if (!response.ok) throw new Error();
      setEvent(await response.json()); setNotice(fa ? "سری رویداد ذخیره شد؛ تغییرهای آینده بازسازی شدند." : "Event series saved; future occurrences were rebuilt."); router.refresh();
    } catch { setError(fa ? "رویداد ذخیره نشد. نسخه یا زمان را بررسی کنید." : "Could not save event. Check version or time."); }
    finally { setBusy(false); }
  }
  async function remove() {
    if (!window.confirm(fa ? "این رویداد و نوبت‌های آینده حذف شود؟" : "Delete this event and future occurrences?")) return;
    setBusy(true); setError("");
    try {
      const response = await toastFetch(`/api/calendar/events/${event.id}`, { method: "DELETE", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedVersion: event.version, operationId: newOperationId() }) });
      if (!response.ok) throw new Error(); router.push(`/${locale}/calendar`);
    } catch { setError(fa ? "حذف انجام نشد." : "Could not delete event."); }
    finally { setBusy(false); }
  }
  async function updateOne(item: Occurrence, titleOverride: string | null, localTime: string | null, status: "scheduled" | "cancelled") {
    setBusy(true); setError("");
    try {
      const response = await toastFetch(`/api/calendar/occurrences/${item.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ titleOverride, localTime, status, expectedVersion: item.version, operationId: newOperationId() }) });
      if (!response.ok) throw new Error();
      const updated = await response.json(); setOccurrences((current) => current.map((value) => value.id === item.id ? { ...value, ...updated, titleOverride } : value));
    } catch { setError(fa ? "این نوبت تغییر نکرد." : "Could not change this occurrence."); }
    finally { setBusy(false); }
  }
  return <section className="content-card glass-panel module-section"><h2>{fa ? "ویرایش رویداد یا سری" : "Edit event or series"}</h2>
    <form className="module-form" onSubmit={save} key={event.version}><label className="field-label" htmlFor="edit-event-title">{fa ? "عنوان" : "Title"}</label><input id="edit-event-title" name="title" defaultValue={event.title} disabled={!ready || busy} required minLength={2}/>
      <label className="quality-check"><input type="checkbox" checked={allDay} disabled={!ready || busy} onChange={(e) => setAllDay(e.target.checked)}/>{fa ? "تمام روز" : "All day"}</label>
      <div className="module-grid-two"><div><label className="field-label" htmlFor="edit-event-start">{fa ? "تاریخ شروع" : "Start date"}</label><GlassDateInput id="edit-event-start" name="startDate" type="date" defaultValue={event.startDate} disabled={!ready || busy} required/></div>
      <div><label className="field-label" htmlFor="edit-event-end">{fa ? "تاریخ پایان" : "End date"}</label><GlassDateInput id="edit-event-end" name="endDate" type="date" defaultValue={event.endDate || ""} disabled={!ready || busy}/></div></div>
      {!allDay && <div className="module-grid-two"><div><label className="field-label" htmlFor="edit-event-time">{fa ? "ساعت محلی" : "Local time"}</label><GlassTimeInput id="edit-event-time" name="localTime" type="time" defaultValue={event.localTime || ""} disabled={!ready || busy} required/></div>
        <div><label className="field-label" htmlFor="edit-event-duration">{fa ? "دقیقه" : "Minutes"}</label><input id="edit-event-duration" name="durationMinutes" type="number" inputMode="numeric" min="1" max="10080" defaultValue={event.durationMinutes || 60} disabled={!ready || busy} required/></div></div>}
      <label className="field-label" htmlFor="edit-event-repeat">{fa ? "تکرار" : "Repeat"}</label><GlassSelect id="edit-event-repeat" name="frequency" value={rule?.frequency || "none"} disabled={!ready || busy} onChange={(e) => setRule((current) => e.target.value === "none" ? null : { ...(current || { calendar: "persian", interval: 1, weekdays: [], monthEndPolicy: "skip", untilDate: null }), frequency: e.target.value as Rule["frequency"] })}>
        <option value="none">{fa ? "بدون تکرار" : "None"}</option><option value="daily">{fa ? "روزانه" : "Daily"}</option><option value="weekly">{fa ? "هفتگی" : "Weekly"}</option><option value="monthly">{fa ? "ماهانه" : "Monthly"}</option><option value="yearly">{fa ? "سالانه" : "Yearly"}</option></GlassSelect>
      {rule && <><div className="module-grid-two"><div><label className="field-label" htmlFor="edit-event-calendar">{fa ? "تقویم" : "Calendar"}</label><GlassSelect id="edit-event-calendar" name="calendar" defaultValue={rule.calendar} disabled={!ready || busy}><option value="persian">{fa ? "شمسی" : "Persian"}</option><option value="gregorian">{fa ? "میلادی" : "Gregorian"}</option></GlassSelect></div>
        <div><label className="field-label" htmlFor="edit-event-interval">{fa ? "هر چند دوره" : "Every N periods"}</label><input id="edit-event-interval" name="interval" type="number" inputMode="numeric" min="1" max="12" defaultValue={rule.interval} disabled={!ready || busy}/></div></div>
        <label className="field-label" htmlFor="edit-event-policy">{fa ? "روز ناموجود ماه" : "Missing month day"}</label><GlassSelect id="edit-event-policy" name="monthEndPolicy" defaultValue={rule.monthEndPolicy} disabled={!ready || busy}><option value="skip">{fa ? "رد شود" : "Skip"}</option><option value="last-day">{fa ? "آخر ماه" : "Last day"}</option></GlassSelect>
        <label className="field-label" htmlFor="edit-event-until">{fa ? "تا تاریخ" : "Until"}</label><GlassDateInput id="edit-event-until" name="untilDate" type="date" defaultValue={rule.untilDate || ""} disabled={!ready || busy}/></>}
      <button className="primary-button" disabled={!ready || busy} type="submit">{fa ? "ذخیرهٔ سری" : "Save series"}</button></form>
    <button className="secondary-button" type="button" disabled={!ready || busy} onClick={() => void remove()}>{fa ? "حذف رویداد" : "Delete event"}</button>
    {notice && <p role="status">{notice}</p>}{error && <p className="form-error" role="alert">{error}</p>}
    {rule && <><h2>{fa ? "نوبت‌های آینده؛ ویرایش فقط همین نوبت" : "Upcoming occurrences; edit this occurrence only"}</h2>
      {occurrences.length ? <div className="item-list">{occurrences.map((item) => <form className="module-form" key={item.id} onSubmit={(e) => { e.preventDefault(); const data = new FormData(e.currentTarget);
        void updateOne(item, String(data.get("titleOverride") || "") || null, event.allDay ? null : String(data.get("localTime") || "") || null, item.status); }}>
        <strong>{item.date} · {item.status}</strong><input name="titleOverride" aria-label={fa ? "عنوان این نوبت" : "Occurrence title"} defaultValue={item.titleOverride || ""} placeholder={event.title} disabled={!ready || busy}/>
        {!event.allDay && <GlassTimeInput name="localTime" type="time" aria-label={fa ? "ساعت این نوبت" : "Occurrence time"} disabled={!ready || busy}/>}<div className="module-actions"><button className="secondary-button" type="submit" disabled={!ready || busy}>{fa ? "ذخیرهٔ این نوبت" : "Save occurrence"}</button>
          <button className="secondary-button" type="button" disabled={!ready || busy} onClick={() => void updateOne(item, item.titleOverride, null, item.status === "cancelled" ? "scheduled" : "cancelled")}>{item.status === "cancelled" ? (fa ? "بازگردانی" : "Restore") : (fa ? "لغو نوبت" : "Cancel occurrence")}</button></div></form>)}</div>
        : <p className="empty-message">{fa ? "نوبتی در ۹۰ روز آینده نیست." : "No occurrences in the next 90 days."}</p>}</>}
  </section>;
}
