"use client";

import { toastFetch } from "@/src/components/ui/toast";


import { GlassSelect } from "@/src/components/ui/GlassSelect";
import { GlassDateInput } from "@/src/components/ui/GlassTemporalInput";
import { newOperationId } from "@/src/core/ids/operation-id";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useHydrated } from "./useHydrated";
import type { Locale } from "@/src/i18n/text";

type Task = { id: string; title: string; status: "open" | "done"; version: number; priority: "normal" | "high";
  dueDate: string | null; goalId: string | null; projectId: string | null; parentId: string | null;
  recurrenceId: string | null; isPlanStep: boolean;
  checklist: { id: string; title: string; done: boolean }[]; archivedAt: string | null };
type Goal = { id: string; title: string };
type Project = { id: string; title: string };
type Recurrence = { id: string; active: boolean; startDate: string; calendar: "gregorian" | "persian";
  frequency: "daily" | "weekly" | "monthly" | "yearly"; interval: number; weekdays: number[];
  monthEndPolicy: "skip" | "last-day"; untilDate: string | null; version: number };
const weekdayOptions = [
  { day: 6, fa: "شنبه", en: "Saturday" }, { day: 0, fa: "یکشنبه", en: "Sunday" },
  { day: 1, fa: "دوشنبه", en: "Monday" }, { day: 2, fa: "سه‌شنبه", en: "Tuesday" },
  { day: 3, fa: "چهارشنبه", en: "Wednesday" }, { day: 4, fa: "پنجشنبه", en: "Thursday" },
  { day: 5, fa: "جمعه", en: "Friday" },
];

export function TaskEditor({ locale, initial, goals, projects, initialRecurrence }: {
  locale: Locale; initial: Task; goals: Goal[]; projects: Project[]; initialRecurrence: Recurrence | null }) {
  const fa = locale === "fa";
  const ready = useHydrated();
  const router = useRouter();
  const [task, setTask] = useState(initial);
  const [series, setSeries] = useState(initialRecurrence);
  const [seriesFrequency, setSeriesFrequency] = useState<Recurrence["frequency"]>(initialRecurrence?.frequency ?? "daily");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [checklistDraft, setChecklistDraft] = useState("");
  const [recurrenceStopped, setRecurrenceStopped] = useState(!initialRecurrence?.active);
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    const form = new FormData(event.currentTarget);
    try {
      const response = await toastFetch(`/api/tasks/${task.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: form.get("title"),
          dueDate: series?.active || task.isPlanStep ? task.dueDate : form.get("dueDate") || null,
          priority: form.get("priority"), goalId: task.isPlanStep ? task.goalId : form.get("goalId") || null,
          projectId: form.get("projectId") || null,
          expectedVersion: task.version, operationId: newOperationId() }) });
      if (!response.ok) throw new Error();
      setTask(await response.json()); router.refresh();
      setNotice(fa ? "کار ذخیره شد." : "Task saved.");
    } catch { setError(fa ? "ذخیره انجام نشد. ممکن است نسخهٔ جدیدتری وجود داشته باشد." : "Could not save. A newer version may exist."); }
    finally { setBusy(false); }
  }
  async function action(kind: "archive" | "delete" | "stop-repeat") {
    if (kind === "delete" && !window.confirm(fa ? "این کار حذف شود؟" : "Delete this task?")) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await toastFetch(`/api/tasks/${task.id}`, { method: kind === "delete" ? "DELETE" : "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedVersion: task.version, operationId: newOperationId(), ...(kind === "archive" ? { archived: !task.archivedAt } : {}),
          ...(kind === "stop-repeat" ? { stopRecurrence: true } : {}) }) });
      if (!response.ok) throw new Error();
      if (kind === "delete") router.push(`/${locale}/tasks`);
      else { setTask(await response.json()); if (kind === "stop-repeat") {
        setRecurrenceStopped(true); setSeries((current) => current ? { ...current, active: false } : null);
      } }
    } catch { setError(fa ? "عملیات انجام نشد. صفحه را تازه‌سازی کنید." : "Action failed. Refresh the page."); }
    finally { setBusy(false); }
  }
  async function saveSeries(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!series) return;
    setBusy(true); setError(""); setNotice("");
    const form = new FormData(event.currentTarget);
    try {
      const response = await toastFetch(`/api/tasks/${task.id}/recurrence`, { method: "PATCH",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({
          startDate: form.get("startDate"), calendar: form.get("calendar"),
          frequency: form.get("frequency"), interval: Number(form.get("interval")),
          weekdays: form.getAll("weekdays").map(Number), monthEndPolicy: form.get("monthEndPolicy"),
          untilDate: form.get("untilDate") || null, expectedTaskVersion: task.version,
          expectedRecurrenceVersion: series.version, operationId: newOperationId(),
        }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "SERIES_UPDATE_FAILED");
      setTask(result.task); setSeries(result.recurrence); router.refresh();
      setNotice(fa ? "برنامهٔ آیندهٔ کار ذخیره شد؛ کارهای انجام‌شده تغییر نکردند."
        : "Future schedule saved; completed tasks kept their dates.");
    } catch (reason) {
      const code = reason instanceof Error ? reason.message : "SERIES_UPDATE_FAILED";
      setError(code === "SERIES_ORDER_CONFLICT" ? fa ? "موعد جدید باید بعد از آخرین کار انجام‌شده باشد."
        : "The next date must follow the latest completed task."
        : code === "INVALID_SERIES_START" ? fa ? "تاریخ شروع باید با روزهای انتخاب‌شده سازگار باشد."
          : "The start date must match the selected weekdays."
          : code === "SERIES_HAS_OTHER_OPEN_TASK" || code === "SERIES_DATE_CONFLICT"
            ? fa ? "برای این برنامه کار باز یا تاریخ تکراری وجود دارد." : "This series has another open task or duplicate date."
            : fa ? "ذخیرهٔ برنامه انجام نشد. صفحه را تازه‌سازی کنید."
              : "Could not save the schedule. Refresh the page.");
    } finally { setBusy(false); }
  }
  async function updateChecklist(checklist: Task["checklist"], clearDraft = false) {
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await toastFetch(`/api/tasks/${task.id}`, { method: "PATCH",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({
          checklist, expectedVersion: task.version, operationId: newOperationId(),
        }) });
      if (!response.ok) throw new Error();
      setTask(await response.json());
      if (clearDraft) setChecklistDraft("");
    } catch { setError(fa ? "چک‌لیست ذخیره نشد. صفحه را تازه‌سازی کنید." : "Could not save checklist. Refresh the page."); }
    finally { setBusy(false); }
  }
  return <section className="content-card glass-panel module-section">
    <h2>{fa ? "ویرایش کار" : "Edit task"}</h2>
    {task.parentId && <Link href={`/${locale}/tasks/${task.parentId}`} className="module-back">
      {fa ? "بازگشت به کار اصلی" : "Back to parent task"}</Link>}
    <form className="module-form" onSubmit={save} key={task.version}>
      <label className="field-label" htmlFor="task-title">{fa ? "عنوان" : "Title"}</label>
      <input id="task-title" name="title" defaultValue={task.title} required minLength={2} maxLength={120}
        disabled={busy || !ready} />
      <div className="module-grid-two"><div><label className="field-label" htmlFor="task-date">{fa ? "موعد" : "Due date"}</label>
        <GlassDateInput id="task-date" type="date" name="dueDate" defaultValue={task.dueDate || ""}
          disabled={busy || !ready || !!series?.active || task.isPlanStep} /></div>
      <div><label className="field-label" htmlFor="task-priority">{fa ? "اولویت" : "Priority"}</label>
        <GlassSelect id="task-priority" name="priority" defaultValue={task.priority} disabled={busy || !ready}>
          <option value="normal">{fa ? "عادی" : "Normal"}</option><option value="high">{fa ? "زیاد" : "High"}</option></GlassSelect></div></div>
      <label className="field-label" htmlFor="task-goal">{fa ? "هدف مرتبط" : "Linked goal"}</label>
      <GlassSelect id="task-goal" name="goalId" defaultValue={task.goalId || ""} disabled={busy || !ready || task.isPlanStep}>
        <option value="">{fa ? "بدون هدف" : "No goal"}</option>
        {goals.map((goal) => <option value={goal.id} key={goal.id}>{goal.title}</option>)}</GlassSelect>
      <label className="field-label" htmlFor="task-project">{fa ? "پروژه" : "Project"}</label>
      <GlassSelect id="task-project" name="projectId" defaultValue={task.projectId || ""} disabled={busy || !ready}>
        <option value="">{fa ? "بدون پروژه" : "No project"}</option>
        {projects.map((project) => <option value={project.id} key={project.id}>{project.title}</option>)}</GlassSelect>
      <button className="primary-button" disabled={busy || !ready} type="submit">{fa ? "ذخیره" : "Save"}</button>
    </form>
    <div className="module-form"><h3>{fa ? "چک‌لیست" : "Checklist"}</h3>
      {task.checklist.map((entry) => <div className="list-row" key={entry.id}>
        <label className="row-main"><input type="checkbox" checked={entry.done} disabled={busy || !ready}
          onChange={() => void updateChecklist(task.checklist.map((item) => item.id === entry.id ? { ...item, done: !item.done } : item))}/>
          <span>{entry.title}</span></label>
        <button type="button" className="secondary-button" disabled={busy || !ready}
          aria-label={`${fa ? "حذف مورد چک‌لیست" : "Remove checklist item"}: ${entry.title}`}
          onClick={() => void updateChecklist(task.checklist.filter((item) => item.id !== entry.id))}>
          {fa ? "حذف" : "Remove"}</button></div>)}
      <form className="module-form" onSubmit={(event) => { event.preventDefault(); const title = checklistDraft.trim();
        if (title && task.checklist.length < 100) void updateChecklist([
          ...task.checklist, { id: newOperationId(), title, done: false },
        ], true); }}>
        <label className="field-label" htmlFor="task-checklist-new">{fa ? "مورد جدید" : "New item"}</label>
        <input id="task-checklist-new" value={checklistDraft} onChange={(event) => setChecklistDraft(event.target.value)}
          maxLength={120} disabled={busy || !ready || task.checklist.length >= 100} required/>
        <button className="secondary-button" type="submit" disabled={busy || !ready || task.checklist.length >= 100}>
          {fa ? "افزودن مورد" : "Add item"}</button>
      </form>
    </div>
    {task.isPlanStep && task.goalId && <p>{fa ? "موعد این گام را از برنامهٔ هدف ویرایش کنید: "
      : "Edit this step's date in its goal plan: "}<Link href={`/${locale}/goals/${task.goalId}`}>
      {fa ? "برنامهٔ هدف" : "Goal plan"}</Link></p>}
    {series?.active && task.status === "open" && !task.archivedAt && <div className="module-form">
      <h3>{fa ? "ویرایش برنامهٔ تکرار آینده" : "Edit future repeat schedule"}</h3>
      <p>{fa ? "کارهای انجام‌شده تغییر نمی‌کنند. تاریخ بعدی را به میلادی وارد کنید؛ تقویم تکرار را جدا انتخاب کنید."
        : "Completed tasks keep their dates. Enter the next date in Gregorian format, then choose the recurrence calendar."}</p>
      <form className="module-form" onSubmit={saveSeries} key={series.version}>
        <label className="field-label" htmlFor="series-start">{fa ? "موعد بعدی (میلادی)" : "Next due date (Gregorian)"}</label>
        <GlassDateInput id="series-start" name="startDate" type="date" defaultValue={task.dueDate ?? series.startDate}
          disabled={busy || !ready} required />
        <div className="module-grid-two"><div><label className="field-label" htmlFor="series-calendar">
          {fa ? "تقویم تکرار" : "Recurrence calendar"}</label>
          <GlassSelect id="series-calendar" name="calendar" defaultValue={series.calendar} disabled={busy || !ready}>
            <option value="gregorian">{fa ? "میلادی" : "Gregorian"}</option>
            <option value="persian">{fa ? "شمسی" : "Persian"}</option></GlassSelect></div>
        <div><label className="field-label" htmlFor="series-frequency">{fa ? "تناوب" : "Frequency"}</label>
          <GlassSelect id="series-frequency" name="frequency" value={seriesFrequency}
            disabled={busy || !ready} onChange={(event) => setSeriesFrequency(event.target.value as Recurrence["frequency"])}>
            <option value="daily">{fa ? "روزانه" : "Daily"}</option>
            <option value="weekly">{fa ? "هفتگی" : "Weekly"}</option>
            <option value="monthly">{fa ? "ماهانه" : "Monthly"}</option>
            <option value="yearly">{fa ? "سالانه" : "Yearly"}</option></GlassSelect></div></div>
        <label className="field-label" htmlFor="series-interval">{fa ? "فاصلهٔ تکرار" : "Repeat interval"}</label>
        <input id="series-interval" name="interval" type="number" inputMode="numeric" min="1" max="12"
          defaultValue={series.interval} disabled={busy || !ready} required />
        {seriesFrequency === "weekly" && <fieldset className="module-form" disabled={busy || !ready}>
          <legend>{fa ? "روزهای هفته؛ بدون انتخاب یعنی روز موعد بعدی" : "Weekdays; none means the next due date's weekday"}</legend>
          <div className="module-actions">{weekdayOptions.map((option) => <label key={option.day}>
            <input type="checkbox" name="weekdays" value={option.day}
              defaultChecked={series.weekdays.includes(option.day)} /> {fa ? option.fa : option.en}
          </label>)}</div>
        </fieldset>}
        <label className="field-label" htmlFor="series-month-end">{fa ? "روز ناموجود ماه" : "Missing month day"}</label>
        <GlassSelect id="series-month-end" name="monthEndPolicy" defaultValue={series.monthEndPolicy}
          disabled={busy || !ready}>
          <option value="skip">{fa ? "رد کردن ماه" : "Skip month"}</option>
          <option value="last-day">{fa ? "آخر ماه" : "Last day"}</option></GlassSelect>
        <label className="field-label" htmlFor="series-until">{fa ? "پایان برنامه، اختیاری" : "Repeat until, optional"}</label>
        <GlassDateInput id="series-until" name="untilDate" type="date" defaultValue={series.untilDate ?? ""}
          disabled={busy || !ready} />
        <button className="primary-button" type="submit" disabled={busy || !ready}>
          {fa ? "ذخیرهٔ برنامهٔ آینده" : "Save future schedule"}</button>
      </form>
    </div>}
    <div className="module-actions"><button type="button" className="secondary-button" disabled={busy || !ready} onClick={() => void action("archive")}>{task.archivedAt ? (fa ? "بازگردانی از بایگانی" : "Unarchive") : (fa ? "بایگانی" : "Archive")}</button>
      {task.recurrenceId && !recurrenceStopped && <button type="button" className="secondary-button" disabled={busy || !ready}
        onClick={() => void action("stop-repeat")}>{fa ? "توقف تکرار آینده" : "Stop future repeat"}</button>}
      <button type="button" className="secondary-button" disabled={busy || !ready} onClick={() => void action("delete")}>{fa ? "حذف" : "Delete"}</button></div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
  </section>;
}
