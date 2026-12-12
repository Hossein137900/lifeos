"use client";

import { toastFetch } from "@/src/components/ui/toast";

import { newOperationId } from "@/src/core/ids/operation-id";
import Link from "next/link";
import { useRef, useState } from "react";
import type { Locale } from "@/src/i18n/text";
import { BookmarkMetadataButton } from "@/src/components/ui/BookmarkMetadataButton";
import { useHydrated } from "@/src/components/ui/useHydrated";

type Bookmark = { id: string; url: string; title: string; description: string; favorite: boolean;
  readStatus: "unread" | "reading" | "read"; version: number };
export function BookmarkBoard({ locale, initial }: { locale: Locale; initial: Bookmark[] }) {
  const fa = locale === "fa";
  const ready = useHydrated();
  const formRef = useRef<HTMLFormElement>(null);
  const [items, setItems] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    const form = event.currentTarget; const data = new FormData(form);
    try {
      const response = await toastFetch("/api/bookmarks", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: data.get("url"), title: data.get("title"), description: data.get("description") || "", operationId: newOperationId() }) });
      if (!response.ok) throw new Error();
      const item: Bookmark = await response.json(); setItems((current) => [item, ...current]); form.reset();
    } catch { setError(fa ? "لینک ذخیره نشد. نشانی و عنوان را بررسی کنید." : "Could not save link. Check its address and title."); }
    finally { setBusy(false); }
  }
  async function toggle(item: Bookmark, changes: Partial<Bookmark>) {
    setBusy(true); setError("");
    try {
      const response = await toastFetch(`/api/bookmarks/${item.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...changes, expectedVersion: item.version, operationId: newOperationId() }) });
      if (!response.ok) throw new Error();
      const updated: Bookmark = await response.json(); setItems((current) => current.map((value) => value.id === item.id ? updated : value));
    } catch { setError(fa ? "تغییر ذخیره نشد. صفحه را تازه‌سازی کنید." : "Change was not saved. Refresh the page."); }
    finally { setBusy(false); }
  }
  return <section className="content-card glass-panel module-section"><h2>{fa ? "افزودن لینک" : "Add a link"}</h2>
    <form ref={formRef} className="module-form" onSubmit={create}><label className="field-label" htmlFor="bookmark-url">URL</label><input id="bookmark-url" name="url" type="url" required maxLength={2048} dir="ltr" disabled={!ready}/>
      <BookmarkMetadataButton locale={locale} formRef={formRef}/>
      <label className="field-label" htmlFor="bookmark-title">{fa ? "عنوان" : "Title"}</label><input id="bookmark-title" name="title" required maxLength={200}/>
      <label className="field-label" htmlFor="bookmark-description">{fa ? "توضیح" : "Description"}</label><textarea id="bookmark-description" name="description" rows={2} maxLength={2000}/>
      <button className="primary-button" disabled={busy} type="submit">{fa ? "ذخیرهٔ لینک" : "Save link"}</button></form>
    {error && <p className="form-error" role="alert">{error}</p>}
    <h2>{fa ? "لینک‌های من" : "My links"}</h2>
    {items.length ? <div className="item-list">{items.map((item) => <div className="list-row" key={item.id}>
      <span className="row-main"><Link href={`/${locale}/bookmarks/${item.id}`}><strong>{item.title}</strong></Link><small dir="ltr">{item.url}</small></span>
      <div className="module-actions"><button className="secondary-button" type="button" disabled={busy} aria-label={`${fa ? "علاقه‌مندی" : "Favorite"}: ${item.title}`} onClick={() => void toggle(item, { favorite: !item.favorite })}>{item.favorite ? "★" : "☆"}</button>
        <button className="secondary-button" type="button" disabled={busy} onClick={() => void toggle(item, { readStatus: item.readStatus === "read" ? "unread" : "read" })}>{item.readStatus === "read" ? (fa ? "خوانده‌شده" : "Read") : (fa ? "خواندن" : "Mark read")}</button></div>
    </div>)}</div> : <p className="empty-message">{fa ? "هنوز لینکی ذخیره نشده است." : "No saved links yet."}</p>}
  </section>;
}
