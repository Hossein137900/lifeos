"use client";

import { toastFetch } from "@/src/components/ui/toast";

import { newOperationId } from "@/src/core/ids/operation-id";
import Link from "next/link";
import { useState } from "react";
import { FileUploader, type UploadedFile } from "./FileUploader";
import type { Locale } from "@/src/i18n/text";

export function FileBoard({ locale, initial }: { locale: Locale; initial: UploadedFile[] }) {
  const fa = locale === "fa";
  const [items, setItems] = useState(initial);
  const [cursor, setCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function remove(item: UploadedFile) {
    setBusy(true); setError("");
    try { const response = await toastFetch(`/api/files/${item.id}`, { method: "DELETE", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expectedVersion: item.version, operationId: newOperationId() }) });
      if (!response.ok) throw new Error((await response.json()).error || "DELETE_FAILED");
      setItems((current) => current.filter((value) => value.id !== item.id));
    } catch (reason) { setError(reason instanceof Error ? reason.message : "DELETE_FAILED"); }
    finally { setBusy(false); }
  }
  async function more() {
    setBusy(true); setError("");
    try { const response = await toastFetch(`/api/files${cursor ? `?cursor=${cursor}` : ""}`);
      if (!response.ok) throw new Error();
      const data: { items: UploadedFile[]; nextCursor: string | null } = await response.json();
      setItems((current) => [...current, ...data.items.filter((item) => !current.some((old) => old.id === item.id))]);
      setCursor(data.nextCursor);
    } catch { setError(fa ? "فایل‌ها بارگذاری نشدند." : "Could not load files."); }
    finally { setBusy(false); }
  }
  return <div className="page-stack"><section className="content-card glass-panel module-section">
    <h2>{fa ? "آپلود فایل" : "Upload file"}</h2>
    <FileUploader locale={locale} onUploaded={(item) => setItems((current) => [item, ...current])} />
  </section><section className="content-card glass-panel module-section">
    <h2>{fa ? "فایل‌ها" : "Files"}</h2>
    {error && <p className="form-error" role="alert">{error}</p>}
    {items.length ? <div className="item-list">{items.map((item) => <div className="list-row" key={item.id}>
      <span className="row-main"><Link href={`/${locale}/files/${item.id}`}><strong>{item.filename}</strong></Link>
        <small>{item.mime} · {(item.size / 1024).toFixed(0)} KB</small></span>
      <button className="secondary-button" type="button" disabled={busy} onClick={() => void remove(item)}>
        {fa ? "حذف" : "Delete"}</button></div>)}</div>
      : <p className="empty-message">{fa ? "هنوز فایلی ندارید. یک فایل اضافه کنید." : "No files yet. Upload one to begin."}</p>}
    <button className="secondary-button" type="button" disabled={busy} onClick={() => void more()}>
      {fa ? "فایل‌های بیشتر" : "Load more"}</button>
  </section></div>;
}
