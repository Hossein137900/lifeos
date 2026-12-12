"use client";

import { toastFetch } from "@/src/components/ui/toast";


import { GlassSelect } from "@/src/components/ui/GlassSelect";
import { newOperationId } from "@/src/core/ids/operation-id";
import Link from "next/link";
import { useState } from "react";
import type { Locale } from "@/src/i18n/text";
import { useHydrated } from "./useHydrated";

type Trigger = "task.done" | "reading.finished" | "finance.budget.exceeded" | "market.alert" | "trade.due";
type Kind = "notify" | "create-task" | "create-reminder" | "sync-progress" | "set-mode";
type Action = { kind: Kind; title?: string; dueMinutes?: number; modeId?: string };
type Rule = { id: string; name: string; trigger: Trigger; action: Action;
  condition: { minAmount: string | null }; enabled: boolean; cooldownSeconds: number; version: number };
type Overview = { rules: Rule[]; runs: { id: string; ruleId: string; status: string;
  message: string; createdAt: string }[]; dead: { id: string; trigger: Trigger; error: string | null;
  attempts: number; version: number }[] };
type Template = { id: string; nameFa: string; nameEn: string; trigger: Trigger; action: Action };
const triggerNames: Record<Trigger, { fa: string; en: string }> = {
  "task.done": { fa: "تکمیل کار", en: "Task completed" },
  "reading.finished": { fa: "پایان مطالعه", en: "Reading finished" },
  "finance.budget.exceeded": { fa: "عبور از بودجه", en: "Budget exceeded" },
  "market.alert": { fa: "عبور قیمت معتبر", en: "Valid price crossing" },
  "trade.due": { fa: "موعد معامله", en: "Trade due" },
};
const actionNames: Record<Kind, { fa: string; en: string }> = {
  notify: { fa: "ثبت اعلان", en: "Create notification" },
  "create-task": { fa: "ساخت کار", en: "Create task" },
  "create-reminder": { fa: "ثبت یادآوری", en: "Create reminder" },
  "sync-progress": { fa: "همگام‌سازی پیشرفت منبع", en: "Sync source progress" },
  "set-mode": { fa: "تغییر حالت داخلی", en: "Change app mode" },
};
export function AutomationBoard({ locale, initial, templates }: { locale: Locale; initial: Overview;
  templates: readonly Template[] }) {
  const fa = locale === "fa";
  const ready = useHydrated();
  const [overview, setOverview] = useState(initial);
  const [name, setName] = useState("");
  const [trigger, setTrigger] = useState<Trigger>("task.done");
  const [kind, setKind] = useState<Kind>("notify");
  const [title, setTitle] = useState("");
  const [dueMinutes, setDueMinutes] = useState(10);
  const [modeId, setModeId] = useState("work");
  const [minAmount, setMinAmount] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [preview, setPreview] = useState<{ eligible: boolean; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  function applyTemplate(item: Template) {
    setName(fa ? item.nameFa : item.nameEn); setTrigger(item.trigger); setKind(item.action.kind);
    setTitle(item.action.title ?? ""); setDueMinutes(item.action.dueMinutes ?? 10);
    setModeId(item.action.modeId ?? "work"); setPreview(null);
  }
  function body() {
    const action = kind === "sync-progress" ? { kind } : kind === "set-mode" ? { kind, modeId }
      : kind === "create-reminder" ? { kind, title, dueMinutes } : { kind, title };
    return { name, trigger, condition: { minAmount: minAmount.trim() || null }, action,
      cooldownSeconds: cooldown, operationId: newOperationId() };
  }
  async function reload() {
    const response = await toastFetch("/api/automations", { cache: "no-store" });
    if (!response.ok) throw new Error("REFRESH_FAILED");
    setOverview(await response.json());
  }
  async function refreshHistory() {
    setBusy(true); setError("");
    try { await reload(); }
    catch { setError(fa ? "تاریخچه به‌روز نشد." : "Could not refresh history."); }
    finally { setBusy(false); }
  }
  async function send(url: string, method: string, data: unknown) {
    setBusy(true); setError(""); setNotice("");
    try { const response = await toastFetch(url, { method, headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data) });
      if (!response.ok) throw new Error((await response.json()).error ?? "SAVE_FAILED");
      if (url.endsWith("/preview")) setPreview(await response.json());
      else { await reload(); setPreview(null); setNotice(fa ? "ذخیره شد." : "Saved."); }
    } catch (reason) { setError(reason instanceof Error ? reason.message : "SAVE_FAILED"); }
    finally { setBusy(false); }
  }
  return <div className="page-stack">
    {error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <section className="content-card glass-panel module-section"><h2>{fa ? "قانون تازه" : "New rule"}</h2>
      <p>{fa ? "هر قانون یک رخداد، شرط اختیاری و یک عمل داخلی مجاز دارد. پرداخت بیرونی انجام نمی‌شود."
        : "Each rule has a trigger, optional condition and one approved internal action. No external payment runs."}</p>
      <div className="module-actions">{templates.map((item) => <button className="secondary-button" type="button" key={item.id}
        disabled={!ready || busy}
        onClick={() => applyTemplate(item)}>{fa ? item.nameFa : item.nameEn}</button>)}</div>
      <div className="module-form"><label className="field-label" htmlFor="rule-name">{fa ? "نام" : "Name"}</label>
        <input id="rule-name" value={name} disabled={!ready} onChange={(event) => { setName(event.target.value); setPreview(null); }} maxLength={100} />
        <label className="field-label" htmlFor="rule-trigger">{fa ? "رخداد" : "Trigger"}</label>
        <GlassSelect id="rule-trigger" value={trigger} disabled={!ready} onChange={(event) => { setTrigger(event.target.value as Trigger); setPreview(null); }}>
          {(Object.keys(triggerNames) as Trigger[]).map((value) => <option value={value} key={value}>
            {triggerNames[value][locale]}</option>)}</GlassSelect>
        <label className="field-label" htmlFor="rule-amount">{fa ? "شرط حداقل مبلغ/قیمت (اختیاری)" : "Minimum amount/price (optional)"}</label>
        <input id="rule-amount" dir="ltr" inputMode="decimal" value={minAmount} disabled={!ready}
          onChange={(event) => { setMinAmount(event.target.value); setPreview(null); }} />
        <label className="field-label" htmlFor="rule-action">{fa ? "عمل" : "Action"}</label>
        <GlassSelect id="rule-action" value={kind} disabled={!ready} onChange={(event) => { setKind(event.target.value as Kind); setPreview(null); }}>
          {(Object.keys(actionNames) as Kind[]).map((value) => <option value={value} key={value}>
            {actionNames[value][locale]}</option>)}</GlassSelect>
        {["notify", "create-task", "create-reminder"].includes(kind) && <><label className="field-label" htmlFor="rule-title">
          {fa ? "عنوان عمل" : "Action title"}</label>
          <input id="rule-title" value={title} disabled={!ready} onChange={(event) => { setTitle(event.target.value); setPreview(null); }} maxLength={120} /></>}
        {kind === "create-reminder" && <><label className="field-label" htmlFor="rule-delay">
          {fa ? "تأخیر یادآوری به دقیقه" : "Reminder delay in minutes"}</label>
          <input id="rule-delay" type="number" inputMode="numeric" min={1} max={10080} value={dueMinutes} disabled={!ready}
            onChange={(event) => setDueMinutes(Number(event.target.value))} /></>}
        {kind === "set-mode" && <><label className="field-label" htmlFor="rule-mode">{fa ? "حالت" : "Mode"}</label>
          <GlassSelect id="rule-mode" value={modeId} disabled={!ready} onChange={(event) => setModeId(event.target.value)}>
            {["default", "work", "study", "travel", "rest"].map((value) =>
              <option value={value} key={value}>{value}</option>)}</GlassSelect></>}
        <label className="field-label" htmlFor="rule-cooldown">{fa ? "فاصلهٔ حداقل اجرا به ثانیه" : "Cooldown seconds"}</label>
        <input id="rule-cooldown" type="number" inputMode="numeric" min={0} max={86400} value={cooldown} disabled={!ready}
          onChange={(event) => setCooldown(Number(event.target.value))} />
        <div className="module-actions"><button className="secondary-button" type="button" disabled={!ready || busy || name.trim().length < 2}
          onClick={() => void send("/api/automations/preview", "POST", body())}>{fa ? "پیش‌نمایش" : "Preview"}</button>
          <button className="primary-button" type="button" disabled={!ready || busy || !preview}
            onClick={() => void send("/api/automations", "POST", body())}>{fa ? "ذخیرهٔ قانون" : "Save rule"}</button></div>
        {preview && <p role="status">{preview.eligible ? fa ? "آمادهٔ اجرا" : "Ready to run"
          : <>{fa ? "ماژول اتوماسیون را در داشبورد فعال کنید." : "Enable Automation in the dashboard."}
            <Link href={`/${locale}`}>{fa ? "داشبورد" : "Dashboard"}</Link></>}</p>}
      </div>
    </section>
    <section className="content-card glass-panel module-section"><h2>{fa ? "قوانین" : "Rules"}</h2>
      {overview.rules.length ? <div className="item-list">{overview.rules.map((rule) => <div className="list-row" key={rule.id}>
        <span className="row-main"><strong>{rule.name}</strong><small>{triggerNames[rule.trigger][locale]} → {actionNames[rule.action.kind][locale]}</small></span>
        <button className="secondary-button" type="button" disabled={!ready || busy} onClick={() => void send(`/api/automations/${rule.id}`,
          "PATCH", { enabled: !rule.enabled, expectedVersion: rule.version, operationId: newOperationId() })}>
          {rule.enabled ? fa ? "خاموش" : "Disable" : fa ? "روشن" : "Enable"}</button></div>)}</div>
        : <p className="empty-message">{fa ? "قانونی ندارید." : "No rules yet."}</p>}
    </section>
    <section className="content-card glass-panel module-section"><h2>{fa ? "تاریخچه و خطاها" : "History and errors"}</h2>
      <button className="secondary-button" type="button" disabled={!ready || busy} onClick={() => void refreshHistory()}>
        {fa ? "به‌روزرسانی تاریخچه" : "Refresh history"}</button>
      {overview.runs.length ? <div className="item-list">{overview.runs.map((run) => <div className="list-row" key={run.id}>
        <span>{run.status} · {run.message}</span><time>{new Date(run.createdAt).toLocaleString(fa ? "fa-IR" : "en-US")}</time>
      </div>)}</div> : <p className="empty-message">{fa ? "اجرایی ثبت نشده است." : "No runs yet."}</p>}
      {overview.dead.map((event) => <div className="list-row" key={event.id}><span>{event.trigger} · {event.error}</span>
        <button className="secondary-button" type="button" disabled={!ready || busy} onClick={() => void send(`/api/automations/retry/${event.id}`,
          "POST", { expectedVersion: event.version })}>{fa ? "تلاش دوباره" : "Retry"}</button></div>)}
    </section>
  </div>;
}
