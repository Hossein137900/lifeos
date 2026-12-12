"use client";

import { toastFetch } from "@/src/components/ui/toast";

import { newOperationId } from "@/src/core/ids/operation-id";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { Locale } from "@/src/i18n/text";
import { useHydrated } from "./useHydrated";

type Project = { id: string; title: string; status: "active" | "paused" | "done"; version: number };
export function ProjectBoard({ locale, initial }: { locale: Locale; initial: Project[] }) {
  const fa = locale === "fa";
  const ready = useHydrated();
  const [items, setItems] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    async function refresh() {
      try {
        const response = await toastFetch("/api/projects", { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error();
        const data = await response.json() as { items: Project[] };
        if (!controller.signal.aborted) setItems(data.items);
      } catch {
        if (!controller.signal.aborted) setError(fa ? "پروژه‌ها بارگذاری نشدند." : "Could not load projects.");
      }
    }
    void refresh();
    return () => controller.abort();
  }, [fa]);
  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    const form = event.currentTarget;
    try {
      const response = await toastFetch("/api/projects", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: new FormData(form).get("title"), operationId: newOperationId() }) });
      if (!response.ok) throw new Error();
      const created: Project = await response.json();
      setItems((current) => [created, ...current]); form.reset();
    } catch { setError(fa ? "پروژه ذخیره نشد." : "Could not save project."); }
    finally { setBusy(false); }
  }
  return <section className="content-card glass-panel module-section"><h2>{fa ? "پروژه‌ها" : "Projects"}</h2>
    <form className="module-form" onSubmit={create}><label className="field-label" htmlFor="project-title">{fa ? "عنوان پروژه" : "Project title"}</label>
      <input id="project-title" name="title" required minLength={2} maxLength={120} disabled={!ready || busy}/><button type="submit" className="primary-button" disabled={!ready || busy}>{fa ? "افزودن پروژه" : "Add project"}</button></form>
    {error && <p className="form-error" role="alert">{error}</p>}
    {items.length ? <div className="item-list">{items.map((item) => <Link className="list-row" href={`/${locale}/projects/${item.id}`} key={item.id}><span className="row-main"><strong>{item.title}</strong><small>{fa ? { active: "فعال", paused: "مکث", done: "تمام‌شده" }[item.status] : { active: "Active", paused: "Paused", done: "Done" }[item.status]}</small></span></Link>)}</div>
      : <p className="empty-message">{fa ? "هنوز پروژه‌ای ندارید." : "No projects yet."}</p>}
  </section>;
}
