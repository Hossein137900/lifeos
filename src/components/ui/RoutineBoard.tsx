"use client";

import { toastFetch } from "@/src/components/ui/toast";

import { newOperationId } from "@/src/core/ids/operation-id";
import { useState } from "react";
import type { Locale } from "@/src/i18n/text";
import { useHydrated } from "@/src/components/ui/useHydrated";

type Step = { id: string; title: string };
type Routine = { id: string; title: string; steps: Step[]; activeWeekdays: number[]; today: string;
  configuredSteps: Step[]; activeToday: boolean; completedStepIds: string[]; entryVersion: number;
  completedDays: number; version: number; history: { date: string; completed: number; total: number; complete: boolean }[] };
type Editing = { id: string; title: string; steps: { id: string | null; title: string }[]; days: number[] };
const weekdays = [{ id: 6, fa: "شنبه", en: "Sat" }, { id: 0, fa: "یکشنبه", en: "Sun" },
  { id: 1, fa: "دوشنبه", en: "Mon" }, { id: 2, fa: "سه‌شنبه", en: "Tue" },
  { id: 3, fa: "چهارشنبه", en: "Wed" }, { id: 4, fa: "پنجشنبه", en: "Thu" },
  { id: 5, fa: "جمعه", en: "Fri" }];

export function RoutineBoard({ locale, initial }: { locale: Locale; initial: Routine[] }) {
  const fa = locale === "fa";
  const ready = useHydrated();
  const [items, setItems] = useState(initial);
  const [days, setDays] = useState([0, 1, 2, 3, 4, 5, 6]);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function reload() {
    const response = await toastFetch("/api/routines", { cache: "no-store" });
    if (!response.ok) throw new Error("LOAD_FAILED");
    setItems((await response.json() as { items: Routine[] }).items);
  }
  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    const form = event.currentTarget;
    const data = new FormData(form);
    const steps = String(data.get("steps") || "").split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
    try {
      const response = await toastFetch("/api/routines", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: data.get("title"), steps, activeWeekdays: days, operationId: newOperationId() }) });
      if (!response.ok) throw new Error("CREATE_FAILED");
      await reload(); form.reset();
    } catch { setError(fa ? "روتین ذخیره نشد. دست‌کم دو گام و یک روز فعال لازم است." :
      "Could not save routine. Add at least two steps and one active day."); }
    finally { setBusy(false); }
  }
  async function toggle(item: Routine, step: Step) {
    setBusy(true); setError("");
    try {
      const response = await toastFetch(`/api/routines/${item.id}/entries`, { method: "PUT",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ date: item.today, stepId: step.id,
          completed: !item.completedStepIds.includes(step.id), expectedVersion: item.entryVersion,
          operationId: newOperationId() }) });
      if (!response.ok) throw new Error("CONFLICT");
      await reload();
    } catch { setError(fa ? "گام ثبت نشد. صفحه را تازه‌سازی کنید." : "Could not save step. Refresh the page."); }
    finally { setBusy(false); }
  }
  async function remove(item: Routine) {
    setBusy(true); setError("");
    try {
      const response = await toastFetch(`/api/routines/${item.id}`, { method: "DELETE", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedVersion: item.version, operationId: newOperationId() }) });
      if (!response.ok) throw new Error("CONFLICT");
      setItems((current) => current.filter((value) => value.id !== item.id));
    } catch { setError(fa ? "حذف انجام نشد. صفحه را تازه‌سازی کنید." : "Could not delete. Refresh the page."); }
    finally { setBusy(false); }
  }
  async function saveEdit(event: React.FormEvent<HTMLFormElement>, item: Routine) {
    event.preventDefault();
    if (!editing || editing.id !== item.id) return;
    setBusy(true); setError("");
    try {
      const response = await toastFetch(`/api/routines/${item.id}`, { method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: editing.title, steps: editing.steps, activeWeekdays: editing.days,
          expectedVersion: item.version, operationId: newOperationId() }) });
      if (!response.ok) throw new Error("ROUTINE_EDIT_FAILED");
      await reload(); setEditing(null);
    } catch { setError(fa ? "ویرایش ذخیره نشد. صفحه را تازه‌سازی کنید." : "Could not save routine changes. Refresh the page."); }
    finally { setBusy(false); }
  }
  return <section className="content-card glass-panel module-section">
    <h2>{fa ? "روتین‌های چندمرحله‌ای" : "Multi-step routines"}</h2>
    <form className="module-form" onSubmit={create}>
      <label className="field-label" htmlFor="routine-title">{fa ? "نام روتین" : "Routine name"}</label>
      <input id="routine-title" name="title" minLength={2} maxLength={120} required disabled={!ready}/>
      <label className="field-label" htmlFor="routine-steps">{fa ? "هر گام در یک خط" : "One step per line"}</label>
      <textarea id="routine-steps" name="steps" rows={4} required placeholder={fa ? "آب بنوشید\nکتاب بخوانید" : "Drink water\nRead a book"} />
      <div className="module-actions" role="group" aria-label={fa ? "روزهای فعال" : "Active days"}>
        {weekdays.map((day) => <button key={day.id} type="button"
          className={days.includes(day.id) ? "module-chip selected" : "module-chip"}
          onClick={() => setDays((current) => current.includes(day.id) ? current.filter((id) => id !== day.id) : [...current, day.id])}>
          {fa ? day.fa : day.en}</button>)}
      </div>
      <button className="primary-button" type="submit" disabled={busy || !days.length}>
        {fa ? "ساخت روتین" : "Create routine"}</button>
    </form>
    {error && <p className="form-error" role="alert">{error}</p>}
    {items.length ? <div className="item-list">{items.map((item) => <div key={item.id} className="module-section">
      <h3>{item.title}</h3>
      <p>{fa ? `${item.completedDays} روز کامل در ۳۰ روز اخیر` : `${item.completedDays} complete days in the last 30 days`}</p>
      {item.history.length > 0 && <details><summary>{fa ? "سابقهٔ ۳۰ روز اخیر" : "Last 30 days"}</summary>
        <ul>{item.history.map((entry) => <li key={entry.date}><bdi>{entry.date}</bdi> ·
          {fa ? ` ${entry.completed} از ${entry.total} گام` : ` ${entry.completed} of ${entry.total} steps`}
          {entry.complete ? (fa ? " · کامل" : " · complete") : ""}</li>)}</ul></details>}
      {!item.activeToday && <p className="empty-message">{fa ? "امروز روز فعال این روتین نیست." : "This routine is not scheduled today."}</p>}
      {item.steps.map((step) => <label key={step.id} className="quality-check">
        <input type="checkbox" checked={item.completedStepIds.includes(step.id)}
          disabled={busy || !item.activeToday} onChange={() => void toggle(item, step)} /> {step.title}</label>)}
      <div className="module-actions"><button className="secondary-button" type="button" disabled={busy}
        onClick={() => setEditing(editing?.id === item.id ? null : { id: item.id, title: item.title,
          steps: item.configuredSteps.map((step) => ({ ...step })), days: [...item.activeWeekdays] })}>
        {editing?.id === item.id ? (fa ? "بستن ویرایش" : "Close edit") : (fa ? "ویرایش روتین" : "Edit routine")}</button>
        <button className="secondary-button" type="button" disabled={busy} onClick={() => void remove(item)}>
          {fa ? "حذف روتین" : "Delete routine"}</button></div>
      {editing?.id === item.id && <form className="module-form" onSubmit={(event) => void saveEdit(event, item)}>
        <label className="field-label" htmlFor="edit-routine-title">{fa ? "نام روتین" : "Routine name"}</label>
        <input id="edit-routine-title" value={editing.title} minLength={2} maxLength={120} required
          onChange={(event) => setEditing((current) => current && ({ ...current, title: event.target.value }))}/>
        <h4>{fa ? "گام‌های روزهای آینده" : "Steps for future days"}</h4>
        {editing.steps.map((step, index) => <div className="module-actions" key={step.id ?? `new-${index}`}>
          <label className="field-label" htmlFor={`edit-routine-step-${index}`}>{fa ? `گام ${index + 1}` : `Step ${index + 1}`}</label>
          <input id={`edit-routine-step-${index}`} value={step.title} required maxLength={120}
            onChange={(event) => setEditing((current) => current && ({ ...current,
              steps: current.steps.map((value, at) => at === index ? { ...value, title: event.target.value } : value) }))}/>
          <button type="button" className="secondary-button" disabled={busy}
            onClick={() => setEditing((current) => current && ({ ...current,
              steps: current.steps.filter((_, at) => at !== index) }))}>{fa ? "حذف گام" : "Remove step"}</button>
        </div>)}
        <button type="button" className="secondary-button" disabled={busy || editing.steps.length >= 12}
          onClick={() => setEditing((current) => current && ({ ...current,
            steps: [...current.steps, { id: null, title: "" }] }))}>{fa ? "گام تازه" : "Add step"}</button>
        <div className="module-actions" role="group" aria-label={fa ? "روزهای فعال ویرایش" : "Edit active days"}>
          {weekdays.map((day) => <button key={day.id} type="button"
            className={editing.days.includes(day.id) ? "module-chip selected" : "module-chip"}
            onClick={() => setEditing((current) => current && ({ ...current,
              days: current.days.includes(day.id) ? current.days.filter((id) => id !== day.id) : [...current.days, day.id] }))}>
            {fa ? day.fa : day.en}</button>)}
        </div>
        <p>{fa ? "تغییر گام‌ها و روزها، سابقهٔ ثبت‌شده را بازنویسی نمی‌کند." :
          "Changes to steps and days do not rewrite recorded history."}</p>
        <button type="submit" className="primary-button" disabled={busy || !editing.days.length || editing.steps.length < 2 ||
          editing.title.trim().length < 2 || editing.steps.some((step) => !step.title.trim())}>
          {fa ? "ذخیرهٔ تغییرات" : "Save changes"}</button>
      </form>}
    </div>)}</div> : <p className="empty-message">{fa ? "هنوز روتینی ندارید. یک روتین چندگامی بسازید." :
      "No routines yet. Create one with a few steps."}</p>}
  </section>;
}
