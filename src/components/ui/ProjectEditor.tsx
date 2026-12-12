"use client";

import { toastFetch } from "@/src/components/ui/toast";


import { GlassSelect } from "@/src/components/ui/GlassSelect";
import { newOperationId } from "@/src/core/ids/operation-id";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Locale } from "@/src/i18n/text";
import { useHydrated } from "./useHydrated";

type Project = { id: string; title: string; status: "active" | "paused" | "done"; version: number };
export function ProjectEditor({ locale, initial }: { locale: Locale; initial: Project }) {
  const fa = locale === "fa";
  const ready = useHydrated();
  const router = useRouter();
  const [item, setItem] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    const form = new FormData(event.currentTarget);
    try {
      const response = await toastFetch(`/api/projects/${item.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: form.get("title"), status: form.get("status"), expectedVersion: item.version, operationId: newOperationId() }) });
      if (!response.ok) throw new Error();
      setItem(await response.json()); router.refresh();
    } catch { setError(fa ? "پروژه ذخیره نشد." : "Could not save project."); }
    finally { setBusy(false); }
  }
  async function remove() {
    if (!window.confirm(fa ? "این پروژه حذف شود؟" : "Delete this project?")) return;
    setBusy(true); setError("");
    try {
      const response = await toastFetch(`/api/projects/${item.id}`, { method: "DELETE",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({
          expectedVersion: item.version, operationId: newOperationId(),
        }) });
      if (!response.ok) {
        const result = await response.json() as { error?: string };
        throw new Error(result.error || "PROJECT_DELETE_FAILED");
      }
      router.push(`/${locale}/projects`);
    } catch (reason) {
      const code = reason instanceof Error ? reason.message : "PROJECT_DELETE_FAILED";
      setError(code === "PROJECT_HAS_TASKS"
        ? fa ? "پیش از حذف پروژه، کارهای آن را حذف یا به پروژهٔ دیگری منتقل کنید."
          : "Delete or move this project's tasks first."
        : fa ? "پروژه حذف نشد. صفحه را تازه‌سازی کنید." : "Could not delete project. Refresh the page.");
    } finally { setBusy(false); }
  }
  return <section className="content-card glass-panel module-section"><h2>{fa ? "ویرایش پروژه" : "Edit project"}</h2>
    <form className="module-form" onSubmit={save} key={item.version}><label className="field-label" htmlFor="project-edit-title">{fa ? "عنوان" : "Title"}</label>
      <input id="project-edit-title" name="title" defaultValue={item.title} disabled={!ready || busy} required minLength={2} maxLength={120}/>
      <label className="field-label" htmlFor="project-status">{fa ? "وضعیت" : "Status"}</label>
      <GlassSelect id="project-status" name="status" defaultValue={item.status} disabled={!ready || busy}><option value="active">{fa ? "فعال" : "Active"}</option><option value="paused">{fa ? "مکث" : "Paused"}</option><option value="done">{fa ? "تمام‌شده" : "Done"}</option></GlassSelect>
      <button className="primary-button" disabled={!ready || busy} type="submit">{fa ? "ذخیره" : "Save"}</button></form>
    <button className="secondary-button" type="button" disabled={!ready || busy} onClick={() => void remove()}>
      {fa ? "حذف پروژه" : "Delete project"}</button>
    {error && <p className="form-error" role="alert">{error}</p>}
  </section>;
}
