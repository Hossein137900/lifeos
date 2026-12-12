"use client";

import { toastFetch } from "@/src/components/ui/toast";


import { GlassSelect } from "@/src/components/ui/GlassSelect";
import { newOperationId } from "@/src/core/ids/operation-id";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Locale } from "@/src/i18n/text";
import { BookmarkMetadataButton } from "@/src/components/ui/BookmarkMetadataButton";
import { useHydrated } from "@/src/components/ui/useHydrated";

type Bookmark = { id: string; url: string; title: string; description: string; tags: string[];
  favorite: boolean; readStatus: "unread" | "reading" | "read"; version: number };
export function BookmarkEditor({ locale, initial }: { locale: Locale; initial: Bookmark }) {
  const fa = locale === "fa";
  const ready = useHydrated();
  const formRef = useRef<HTMLFormElement>(null);
  const router = useRouter();
  const [item, setItem] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); const data = new FormData(event.currentTarget);
    try {
      const response = await toastFetch(`/api/bookmarks/${item.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: data.get("url"), title: data.get("title"), description: data.get("description"),
          tags: String(data.get("tags") || "").split(",").map((tag) => tag.trim()).filter(Boolean),
          readStatus: data.get("readStatus"), favorite: data.get("favorite") === "on",
          expectedVersion: item.version, operationId: newOperationId() }) });
      if (!response.ok) throw new Error(); setItem(await response.json()); router.refresh();
    } catch { setError(fa ? "ذخیره انجام نشد." : "Could not save changes."); }
    finally { setBusy(false); }
  }
  async function remove() {
    if (!window.confirm(fa ? "این لینک حذف شود؟" : "Delete this link?")) return;
    const response = await toastFetch(`/api/bookmarks/${item.id}`, { method: "DELETE", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expectedVersion: item.version, operationId: newOperationId() }) });
    if (response.ok) router.push(`/${locale}/bookmarks`);
    else setError(fa ? "حذف انجام نشد." : "Could not delete link.");
  }
  return <section className="content-card glass-panel module-section"><h2>{fa ? "ویرایش لینک" : "Edit link"}</h2>
    <form ref={formRef} className="module-form" onSubmit={save} key={item.version}><label className="field-label" htmlFor="edit-bookmark-url">URL</label><input id="edit-bookmark-url" name="url" type="url" dir="ltr" required defaultValue={item.url} disabled={!ready}/>
      <BookmarkMetadataButton locale={locale} formRef={formRef}/>
      <label className="field-label" htmlFor="edit-bookmark-title">{fa ? "عنوان" : "Title"}</label><input id="edit-bookmark-title" name="title" required defaultValue={item.title}/>
      <label className="field-label" htmlFor="edit-bookmark-description">{fa ? "توضیح" : "Description"}</label><textarea id="edit-bookmark-description" name="description" defaultValue={item.description} rows={3}/>
      <label className="field-label" htmlFor="edit-bookmark-tags">{fa ? "برچسب‌ها" : "Tags"}</label><input id="edit-bookmark-tags" name="tags" defaultValue={item.tags.join(", ")}/>
      <label className="field-label" htmlFor="edit-bookmark-status">{fa ? "وضعیت مطالعه" : "Reading status"}</label><GlassSelect id="edit-bookmark-status" name="readStatus" defaultValue={item.readStatus}><option value="unread">{fa ? "نخوانده" : "Unread"}</option><option value="reading">{fa ? "در حال مطالعه" : "Reading"}</option><option value="read">{fa ? "خوانده‌شده" : "Read"}</option></GlassSelect>
      <label className="quality-check"><input type="checkbox" name="favorite" defaultChecked={item.favorite}/>{fa ? "علاقه‌مندی" : "Favorite"}</label>
      <button className="primary-button" disabled={busy} type="submit">{fa ? "ذخیره" : "Save"}</button></form>
    <div className="module-actions"><a className="secondary-button" href={item.url} target="_blank" rel="noopener noreferrer">{fa ? "بازکردن لینک" : "Open link"}</a>
      <button className="secondary-button" type="button" onClick={() => void remove()}>{fa ? "حذف" : "Delete"}</button></div>
    {error && <p className="form-error" role="alert">{error}</p>}
  </section>;
}
