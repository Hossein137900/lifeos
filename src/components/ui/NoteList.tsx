"use client";

import { toastFetch } from "@/src/components/ui/toast";


import { GlassDateInput } from "@/src/components/ui/GlassTemporalInput";
import { newOperationId } from "@/src/core/ids/operation-id";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Locale } from "@/src/i18n/text";

type Note = { id: string; title: string; body: string; journalDate: string | null; updatedAt: string };
export function NoteList({ locale, initial }: { locale: Locale; initial: Note[] }) {
  const fa = locale === "fa";
  const router = useRouter();
  const [items, setItems] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      const response = await toastFetch("/api/notes", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: data.get("title"), body: data.get("body") || "", journalDate: data.get("journalDate") || null,
          operationId: newOperationId() }) });
      if (!response.ok) throw new Error();
      const note: Note = await response.json();
      setItems((current) => [note, ...current]); form.reset(); router.push(`/${locale}/notes/${note.id}`);
    } catch { setError(fa ? "یادداشت ذخیره نشد." : "Could not save note."); }
    finally { setBusy(false); }
  }
  return <section className="content-card glass-panel module-section"><h2>{fa ? "یادداشت جدید" : "New note"}</h2>
    <form className="module-form" onSubmit={create}><label className="field-label" htmlFor="new-note-title">{fa ? "عنوان" : "Title"}</label>
      <input id="new-note-title" name="title" required maxLength={200}/><label className="field-label" htmlFor="new-note-body">{fa ? "متن" : "Text"}</label>
      <textarea id="new-note-body" name="body" rows={3}/><label className="field-label" htmlFor="new-note-date">{fa ? "تاریخ دفتر روزانه، اختیاری" : "Journal date, optional"}</label>
      <GlassDateInput id="new-note-date" name="journalDate" type="date"/><button type="submit" disabled={busy} className="primary-button">{fa ? "ایجاد یادداشت" : "Create note"}</button></form>
    {error && <p className="form-error" role="alert">{error}</p>}
    <h2>{fa ? "یادداشت‌ها" : "Notes"}</h2>
    {items.length ? <div className="item-list">{items.map((item) => <Link className="list-row" href={`/${locale}/notes/${item.id}`} key={item.id}><span className="row-main"><strong>{item.title}</strong><small>{item.journalDate || item.body.slice(0, 100)}</small></span></Link>)}</div>
      : <p className="empty-message">{fa ? "هنوز یادداشتی نیست." : "No notes yet."}</p>}
  </section>;
}
