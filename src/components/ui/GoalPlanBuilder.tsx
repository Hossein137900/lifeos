"use client";

import { toastFetch } from "@/src/components/ui/toast";


import { GlassSelect } from "@/src/components/ui/GlassSelect";
import { GlassDateInput } from "@/src/components/ui/GlassTemporalInput";
import { newOperationId } from "@/src/core/ids/operation-id";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Locale } from "@/src/i18n/text";
import { useHydrated } from "./useHydrated";

type Step = { date: string; title: string; exists: boolean };
type AppliedStep = { id: string; title: string; dueDate: string | null; status: "open" | "done";
  version: number; archivedAt: string | null };
function planError(code: string, fa: boolean) {
  if (code === "PLAN_DATE_CONFLICT") return fa ? "در این تاریخ گام دیگری ثبت شده است." : "Another step already has this date.";
  if (code === "STEP_OUTSIDE_GOAL_DATES") return fa ? "تاریخ باید در بازهٔ هدف باشد." : "Choose a date within the goal period.";
  if (code === "PLAN_STEP_NOT_OPEN") return fa ? "گام انجام‌شده یا بایگانی‌شده را نمی‌توان جابه‌جا کرد." : "A completed or archived step cannot be moved.";
  if (code === "VERSION_CONFLICT") return fa ? "این گام تغییر کرده است؛ صفحه را تازه‌سازی کنید." : "This step changed. Refresh the page.";
  return fa ? "ذخیرهٔ گام انجام نشد. دوباره تلاش کنید." : "Could not save this step. Try again.";
}
function AppliedStepEditor({ step, goalId, locale, ready, blocked, goalStart, goalEnd, onSaved }: {
  step: AppliedStep; goalId: string; locale: Locale; ready: boolean; blocked: boolean;
  goalStart: string | null; goalEnd: string | null; onSaved: (step: AppliedStep) => void;
}) {
  const fa = locale === "fa";
  const [title, setTitle] = useState(step.title);
  const [date, setDate] = useState(step.dueDate ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const response = await toastFetch(`/api/goals/${goalId}/plan/${step.id}`, { method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, date, expectedVersion: step.version, operationId: newOperationId() }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "PLAN_STEP_UPDATE_FAILED");
      onSaved(result as AppliedStep);
    } catch (reason) {
      setError(planError(reason instanceof Error ? reason.message : "PLAN_STEP_UPDATE_FAILED", fa));
    } finally { setBusy(false); }
  }
  return <form className="plan-step-row" onSubmit={save}>
    <div><label className="field-label" htmlFor={`plan-step-title-${step.id}`}>
      {fa ? "عنوان گام" : "Step title"}</label>
      <input id={`plan-step-title-${step.id}`} value={title} onChange={(event) => setTitle(event.target.value)}
        minLength={2} maxLength={120} required disabled={!ready || blocked || busy || step.status !== "open" || !!step.archivedAt} /></div>
    <div><label className="field-label" htmlFor={`plan-step-date-${step.id}`}>
      {fa ? "موعد (میلادی)" : "Due date (Gregorian)"}</label>
      <GlassDateInput id={`plan-step-date-${step.id}`} type="date" value={date}
        min={goalStart ?? undefined} max={goalEnd ?? undefined} onChange={(event) => setDate(event.target.value)}
        required disabled={!ready || blocked || busy || step.status !== "open" || !!step.archivedAt} /></div>
    {step.status === "open" && !step.archivedAt ? <button className="secondary-button" type="submit"
      disabled={!ready || blocked || busy || title.trim().length < 2 || !date ||
        (title === step.title && date === step.dueDate)}>{fa ? "ذخیرهٔ گام" : "Save step"}</button>
      : <Link className="text-link" href={`/${locale}/tasks/${step.id}`}>
        {fa ? "انجام‌شده؛ برای بازگشایی به کار بروید" : "Completed; open task to reopen"}</Link>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </form>;
}
export function GoalPlanBuilder({ locale, goalId, defaultStart, defaultEnd, goalStart, goalEnd, initialApplied }: { locale: Locale;
  goalId: string; defaultStart: string; defaultEnd: string; goalStart: string | null; goalEnd: string | null;
  initialApplied: AppliedStep[] }) {
  const fa = locale === "fa";
  const ready = useHydrated();
  const router = useRouter();
  const [startDate, setStartDate] = useState(defaultStart);
  const [endDate, setEndDate] = useState(defaultEnd);
  const [cadence, setCadence] = useState<"daily" | "weekly">("weekly");
  const [title, setTitle] = useState(fa ? "قدم مطالعه" : "Reading step");
  const [steps, setSteps] = useState<Step[]>([]);
  const [applied, setApplied] = useState(initialApplied);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function preview() {
    setBusy(true); setError(""); setNotice("");
    try { const response = await toastFetch(`/api/goals/${goalId}/plan/preview`, { method: "POST",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ startDate, endDate, cadence, title }) });
      if (!response.ok) throw new Error((await response.json()).error ?? "PLAN_PREVIEW_FAILED");
      setSteps((await response.json()).steps);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "PLAN_PREVIEW_FAILED"); }
    finally { setBusy(false); }
  }
  async function apply() {
    setBusy(true); setError(""); setNotice("");
    try { const response = await toastFetch(`/api/goals/${goalId}/plan`, { method: "POST",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ steps: steps.map(({ date, title }) =>
        ({ date, title })), operationId: newOperationId() }) });
      if (!response.ok) throw new Error((await response.json()).error ?? "PLAN_APPLY_FAILED");
      const listing = await toastFetch(`/api/goals/${goalId}/plan`, { cache: "no-store" });
      if (!listing.ok) throw new Error("PLAN_LIST_FAILED");
      setApplied((await listing.json()).items);
      setSteps([]);
      setNotice(fa ? "قدم‌ها ذخیره شدند؛ اجرای دوباره همان روزها را تکثیر نمی‌کند."
        : "Steps saved. Reapplying the same dates does not duplicate them.");
      router.refresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "PLAN_APPLY_FAILED"); }
    finally { setBusy(false); }
  }
  function savedStep(step: AppliedStep) {
    setApplied((current) => current.map((item) => item.id === step.id ? step : item)
      .sort((a, b) => (a.dueDate ?? "").localeCompare(b.dueDate ?? "")));
    setNotice(fa ? "گام به‌روزرسانی شد." : "Step updated.");
    router.refresh();
  }
  return <section className="content-card glass-panel module-section"><h2>{fa ? "تبدیل هدف به قدم‌ها" : "Turn goal into steps"}</h2>
    {error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <div className="module-form"><div className="module-grid-two"><div><label className="field-label" htmlFor="plan-start">
      {fa ? "از" : "From"}</label><GlassDateInput id="plan-start" type="date" value={startDate}
        onChange={(event) => { setStartDate(event.target.value); setSteps([]); }} /></div>
      <div><label className="field-label" htmlFor="plan-end">{fa ? "تا" : "Through"}</label>
        <GlassDateInput id="plan-end" type="date" value={endDate}
          onChange={(event) => { setEndDate(event.target.value); setSteps([]); }} /></div></div>
      <label className="field-label" htmlFor="plan-cadence">{fa ? "فاصله" : "Cadence"}</label>
      <GlassSelect id="plan-cadence" value={cadence} onChange={(event) => { setCadence(event.target.value as typeof cadence); setSteps([]); }}>
        <option value="daily">{fa ? "روزانه" : "Daily"}</option><option value="weekly">{fa ? "هفتگی" : "Weekly"}</option></GlassSelect>
      <label className="field-label" htmlFor="plan-title">{fa ? "عنوان پایهٔ قدم" : "Base step title"}</label>
      <input id="plan-title" value={title} onChange={(event) => { setTitle(event.target.value); setSteps([]); }} maxLength={120} />
      <button className="secondary-button" type="button" disabled={busy || !ready || !startDate || !endDate || title.trim().length < 2}
        onClick={() => void preview()}>{fa ? "پیش‌نمایش" : "Preview"}</button>
      {steps.length > 0 && <><p>{steps.length} {fa ? "قدم؛ عنوان هرکدام قابل ویرایش است." : "steps; edit any title before applying."}</p>
        <div className="item-list">{steps.map((step, index) => <label className="list-row" key={step.date}>
          <span>{step.date}{step.exists ? fa ? " · موجود" : " · exists" : ""}</span>
          <input value={step.title} maxLength={120} disabled={!ready || busy} onChange={(event) => setSteps((current) =>
            current.map((item, position) => position === index ? { ...item, title: event.target.value } : item))} />
        </label>)}</div><button className="primary-button" type="button" disabled={busy || !ready || steps.some((step) => step.title.trim().length < 2)}
          onClick={() => void apply()}>{fa ? "اعمال قدم‌ها" : "Apply steps"}</button></>}
    </div>
    {applied.length > 0 && <div className="module-form"><h3>{fa ? "گام‌های ثبت‌شده" : "Applied steps"}</h3>
      <p>{fa ? "عنوان و موعد گام‌های باز را ویرایش کنید. گام انجام‌شده در تاریخچه می‌ماند."
        : "Edit open steps here. Completed steps stay in the history."}</p>
      <div className="item-list">{applied.map((step) => <AppliedStepEditor key={`${step.id}:${step.version}`}
        step={step} goalId={goalId} locale={locale} ready={ready} blocked={busy}
        goalStart={goalStart} goalEnd={goalEnd} onSaved={savedStep} />)}</div>
    </div>}
  </section>;
}
