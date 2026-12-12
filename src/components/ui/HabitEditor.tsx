"use client";

import { toastFetch } from "@/src/components/ui/toast";


import { GlassSelect } from "@/src/components/ui/GlassSelect";
import { newOperationId } from "@/src/core/ids/operation-id";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Locale } from "@/src/i18n/text";

type Habit = { id: string; title: string; targetCount: number; unit: string; activeWeekdays: number[];
  restDates: string[]; paused: boolean; goalId: string | null; version: number; today: string; todayCount: number; streak: number };
type Goal = { id: string; title: string };
type Entry = { occurrenceDate: string; count: number; version: number };
const days = [{ id: 6, fa: "شنبه", en: "Sat" }, { id: 0, fa: "یکشنبه", en: "Sun" }, { id: 1, fa: "دوشنبه", en: "Mon" },
  { id: 2, fa: "سه‌شنبه", en: "Tue" }, { id: 3, fa: "چهارشنبه", en: "Wed" }, { id: 4, fa: "پنجشنبه", en: "Thu" }, { id: 5, fa: "جمعه", en: "Fri" }];

export function HabitEditor({ locale, initial, goals, entries }: { locale: Locale; initial: Habit; goals: Goal[]; entries: Entry[] }) {
  const fa = locale === "fa";
  const router = useRouter();
  const [item, setItem] = useState(initial);
  const [weekdays, setWeekdays] = useState(initial.activeWeekdays);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    const data = new FormData(event.currentTarget);
    try {
      const response = await toastFetch(`/api/habits/${item.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: data.get("title"), targetCount: Number(data.get("targetCount")), unit: data.get("unit"),
          activeWeekdays: weekdays, restDates: String(data.get("restDates") || "").split(/[\s,]+/).filter(Boolean),
          goalId: data.get("goalId") || null, expectedVersion: item.version, operationId: newOperationId() }) });
      if (!response.ok) throw new Error();
      const updated = await response.json();
      setItem((current) => ({ ...current, ...updated })); router.refresh();
    } catch { setError(fa ? "ذخیره انجام نشد. تاریخ‌ها یا نسخه را بررسی کنید." : "Could not save. Check dates or version."); }
    finally { setBusy(false); }
  }
  async function action(kind: "pause" | "delete") {
    if (kind === "delete" && !window.confirm(fa ? "این عادت حذف شود؟" : "Delete this habit?")) return;
    setBusy(true); setError("");
    try {
      const response = await toastFetch(`/api/habits/${item.id}`, { method: kind === "delete" ? "DELETE" : "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedVersion: item.version, operationId: newOperationId(), ...(kind === "pause" ? { paused: !item.paused } : {}) }) });
      if (!response.ok) throw new Error();
      if (kind === "delete") router.push(`/${locale}/habits`);
      else { const updated = await response.json(); setItem((current) => ({ ...current, ...updated })); router.refresh(); }
    } catch { setError(fa ? "عملیات انجام نشد." : "Action failed."); }
    finally { setBusy(false); }
  }
  return <section className="content-card glass-panel module-section"><h2>{fa ? "تنظیم عادت" : "Habit settings"}</h2>
    <p>{fa ? "زنجیرهٔ روزهای فعال" : "Active day streak"}: {item.streak}</p>
    <form className="module-form" onSubmit={save} key={item.version}><label className="field-label" htmlFor="habit-edit-title">{fa ? "عنوان" : "Title"}</label><input id="habit-edit-title" name="title" defaultValue={item.title} required minLength={2}/>
      <div className="module-grid-two"><div><label className="field-label" htmlFor="habit-edit-target">{fa ? "هدف" : "Target"}</label><input id="habit-edit-target" name="targetCount" type="number" inputMode="numeric" min="1" max="1000" defaultValue={item.targetCount} required/></div>
      <div><label className="field-label" htmlFor="habit-edit-unit">{fa ? "واحد" : "Unit"}</label><input id="habit-edit-unit" name="unit" defaultValue={item.unit} required/></div></div>
      <fieldset className="module-days"><legend>{fa ? "روزهای فعال" : "Active days"}</legend>{days.map((day) => <label key={day.id}><input type="checkbox" checked={weekdays.includes(day.id)} onChange={(event) => setWeekdays((current) => event.target.checked ? [...current, day.id] : current.filter((value) => value !== day.id))}/>{fa ? day.fa : day.en}</label>)}</fieldset>
      <label className="field-label" htmlFor="habit-rest">{fa ? "روزهای استراحت، YYYY-MM-DD با ویرگول" : "Rest days, YYYY-MM-DD separated by commas"}</label><input id="habit-rest" name="restDates" dir="ltr" defaultValue={item.restDates.join(", ")}/>
      <label className="field-label" htmlFor="habit-goal">{fa ? "هدف مرتبط" : "Linked goal"}</label><GlassSelect id="habit-goal" name="goalId" defaultValue={item.goalId || ""}><option value="">{fa ? "بدون هدف" : "No goal"}</option>{goals.map((goal) => <option key={goal.id} value={goal.id}>{goal.title}</option>)}</GlassSelect>
      <button className="primary-button" type="submit" disabled={busy || !weekdays.length}>{fa ? "ذخیره" : "Save"}</button></form>
    <div className="module-actions"><button className="secondary-button" type="button" disabled={busy} onClick={() => void action("pause")}>{item.paused ? (fa ? "ادامه" : "Resume") : (fa ? "مکث" : "Pause")}</button>
      <button className="secondary-button" type="button" disabled={busy} onClick={() => void action("delete")}>{fa ? "حذف" : "Delete"}</button></div>
    {error && <p className="form-error" role="alert">{error}</p>}
    <h2>{fa ? "۹۰ ثبت اخیر" : "Last 90 entries"}</h2>
    {entries.length ? <div className="item-list">{entries.map((entry) => <div className="list-row" key={entry.occurrenceDate}><span className="row-main"><strong>{entry.occurrenceDate}</strong><small>{entry.count} {item.unit}</small></span></div>)}</div> : <p className="empty-message">{fa ? "هنوز ثبتی ندارید." : "No entries yet."}</p>}
  </section>;
}
