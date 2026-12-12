"use client";

import { toastFetch } from "@/src/components/ui/toast";

import { newOperationId } from "@/src/core/ids/operation-id";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Sparkles } from "lucide-react";
import { text, type Locale } from "@/src/i18n/text";
import { useHydrated } from "@/src/components/ui/useHydrated";

export function GoalForm({ locale }: { locale: Locale }) {
  const t = text[locale];
  const router = useRouter();
  const ready = useHydrated();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [operationId] = useState(() => newOperationId());
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true); setError("");
    try {
      const response = await toastFetch("/api/goals", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: form.get("title"), description: form.get("description"), taskTitle: form.get("taskTitle"), operationId }) });
      if (!response.ok) throw new Error("GOAL_CREATE_FAILED");
      router.push(`/${locale}`);
      router.refresh();
    } catch { setError(t.authError); setBusy(false); }
  }
  return <form className="form-card glass-panel" onSubmit={submit}><div className="form-intro"><span className="stat-icon blue"><Sparkles size={20}/></span><div><strong>{t.newGoal}</strong><p>{t.firstTask}</p></div></div><label className="field-label" htmlFor="goal-title">{t.goalTitle}</label><input id="goal-title" name="title" minLength={2} maxLength={120} required autoFocus disabled={!ready} placeholder={locale === "fa" ? "مثلاً: یادگیری یک مهارت تازه" : "e.g. Learn a new skill"}/><label className="field-label" htmlFor="goal-description">{t.goalDescription}</label><textarea id="goal-description" name="description" maxLength={1000} rows={3} disabled={!ready}/><label className="field-label" htmlFor="task-title">{t.firstTask}</label><input id="task-title" name="taskTitle" minLength={2} maxLength={120} required disabled={!ready} placeholder={locale === "fa" ? "یک قدم کوچک و روشن" : "A small, clear first step"}/>{error && <p className="form-error" role="alert">{error}</p>}<button disabled={!ready || busy} className="primary-button full-button" type="submit">{busy ? t.saving : t.create}<ArrowRight size={18}/></button></form>;
}
