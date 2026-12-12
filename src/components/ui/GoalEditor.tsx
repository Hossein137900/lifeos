"use client";

import { toastFetch } from "@/src/components/ui/toast";


import { GlassDateInput } from "@/src/components/ui/GlassTemporalInput";
import { newOperationId } from "@/src/core/ids/operation-id";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Locale } from "@/src/i18n/text";

type Goal = { id: string; title: string; description: string; target: string | null; unit: string | null;
  plan: string; startDate: string | null; endDate: string | null; archivedAt: string | null; version: number };

export function GoalEditor({ locale, initial, initialProgress }: { locale: Locale; initial: Goal; initialProgress: string }) {
  const fa = locale === "fa";
  const router = useRouter();
  const [goal, setGoal] = useState(initial);
  const [progress, setProgress] = useState(initialProgress);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    const form = new FormData(event.currentTarget);
    try {
      const response = await toastFetch(`/api/goals/${goal.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: form.get("title"), description: form.get("description"), target: form.get("target") || null,
          unit: form.get("unit") || null, plan: form.get("plan"), startDate: form.get("startDate") || null,
          endDate: form.get("endDate") || null, expectedVersion: goal.version, operationId: newOperationId() }) });
      if (!response.ok) throw new Error();
      setGoal(await response.json()); setNotice(fa ? "ذخیره شد." : "Saved."); router.refresh();
    } catch { setError(fa ? "ذخیره انجام نشد. مقدار یا نسخه را بررسی کنید." : "Could not save. Check the value or version."); }
    finally { setBusy(false); }
  }
  async function addProgress(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    const form = event.currentTarget;
    const values = new FormData(form);
    try {
      const response = await toastFetch(`/api/goals/${goal.id}/progress`, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ delta: values.get("delta"), operationId: newOperationId() }) });
      if (!response.ok) throw new Error();
      const current = await toastFetch(`/api/goals/${goal.id}`);
      if (current.ok) setProgress((await current.json()).progress);
      form.reset(); router.refresh(); setNotice(fa ? "پیشرفت ثبت شد." : "Progress recorded.");
    } catch { setError(fa ? "پیشرفت ثبت نشد." : "Could not record progress."); }
    finally { setBusy(false); }
  }
  async function action(kind: "archive" | "delete") {
    if (kind === "delete" && !window.confirm(fa ? "هدف حذف شود؟ هدفِ دارای کار باید ابتدا خالی شود." : "Delete goal? Remove its tasks first.")) return;
    setBusy(true); setError("");
    try {
      const response = await toastFetch(`/api/goals/${goal.id}`, { method: kind === "delete" ? "DELETE" : "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedVersion: goal.version, operationId: newOperationId(), ...(kind === "archive" ? { archived: !goal.archivedAt } : {}) }) });
      if (!response.ok) throw new Error();
      if (kind === "delete") router.push(`/${locale}/goals`);
      else { setGoal(await response.json()); router.refresh(); }
    } catch { setError(fa ? "عملیات انجام نشد. کارهای مرتبط یا نسخه را بررسی کنید." : "Action failed. Check linked tasks or version."); }
    finally { setBusy(false); }
  }
  return <section className="content-card glass-panel module-section">
    <h2>{fa ? "برنامه و پیشرفت" : "Plan and progress"}</h2>
    <p className="module-metric">{progress}{goal.target ? ` / ${goal.target}` : ""} {goal.unit || ""}</p>
    <form className="module-form" onSubmit={save} key={goal.version}>
      <label className="field-label" htmlFor="goal-edit-title">{fa ? "عنوان" : "Title"}</label><input id="goal-edit-title" name="title" defaultValue={goal.title} required minLength={2} maxLength={120}/>
      <label className="field-label" htmlFor="goal-edit-description">{fa ? "توضیح" : "Description"}</label><textarea id="goal-edit-description" name="description" defaultValue={goal.description} maxLength={1000} rows={3}/>
      <div className="module-grid-two"><div><label className="field-label" htmlFor="goal-target">{fa ? "مقدار هدف" : "Target amount"}</label><input id="goal-target" name="target" inputMode="decimal" defaultValue={goal.target || ""}/></div>
      <div><label className="field-label" htmlFor="goal-unit">{fa ? "واحد" : "Unit"}</label><input id="goal-unit" name="unit" defaultValue={goal.unit || ""} maxLength={30}/></div></div>
      <div className="module-grid-two"><div><label className="field-label" htmlFor="goal-start">{fa ? "شروع" : "Start"}</label><GlassDateInput id="goal-start" type="date" name="startDate" defaultValue={goal.startDate || ""}/></div>
      <div><label className="field-label" htmlFor="goal-end">{fa ? "پایان" : "End"}</label><GlassDateInput id="goal-end" type="date" name="endDate" defaultValue={goal.endDate || ""}/></div></div>
      <label className="field-label" htmlFor="goal-plan">{fa ? "برنامه" : "Plan"}</label><textarea id="goal-plan" name="plan" defaultValue={goal.plan} maxLength={4000} rows={4}/>
      <button className="primary-button" disabled={busy} type="submit">{fa ? "ذخیرهٔ هدف" : "Save goal"}</button>
    </form>
    <form className="module-form" onSubmit={addProgress}><label className="field-label" htmlFor="goal-delta">{fa ? "ثبت پیشرفت دستی؛ عدد منفی برای اصلاح" : "Manual progress; use a negative value to correct"}</label>
      <div className="module-grid-two"><input id="goal-delta" name="delta" inputMode="decimal" required/><button className="secondary-button" disabled={busy} type="submit">{fa ? "ثبت پیشرفت" : "Record progress"}</button></div></form>
    <div className="module-actions"><button className="secondary-button" disabled={busy} type="button" onClick={() => void action("archive")}>{goal.archivedAt ? (fa ? "بازگردانی" : "Unarchive") : (fa ? "بایگانی" : "Archive")}</button>
      <button className="secondary-button" disabled={busy} type="button" onClick={() => void action("delete")}>{fa ? "حذف" : "Delete"}</button></div>
    {notice && <p role="status">{notice}</p>}{error && <p role="alert" className="form-error">{error}</p>}
  </section>;
}
