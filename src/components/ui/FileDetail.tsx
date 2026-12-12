"use client";

import { newOperationId } from "@/src/core/ids/operation-id";
import Image from "next/image";
import { useState } from "react";
import { FilePdfPreview } from "./FilePdfPreview";
import { useHydrated } from "./useHydrated";
import { RelatedItems } from "./RelatedItems";
import type { UploadedFile } from "./FileUploader";
import type { Locale } from "@/src/i18n/text";
import type { EntityRef } from "@/src/core/relations/service";

type LinkedItem = { id: string; version: number; title: string; relationType: string; managed?: boolean;
  other: EntityRef;
  href: string | null };
export function FileDetail({ locale, initial, links }: { locale: Locale; initial: UploadedFile; links: LinkedItem[] }) {
  const fa = locale === "fa";
  const ready = useHydrated();
  const [item, setItem] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const src = `/api/files/${item.id}/content`;
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    const data = new FormData(event.currentTarget);
    const response = await fetch(`/api/files/${item.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filename: data.get("filename"), tags: String(data.get("tags") || "").split(",")
        .map((value) => value.trim()).filter(Boolean), expectedVersion: item.version, operationId: newOperationId() }) });
    if (response.ok) setItem(await response.json());
    else setError(fa ? "ویرایش ذخیره نشد. صفحه را تازه‌سازی کنید." : "Could not save. Refresh the page.");
    setBusy(false);
  }
  return <div className="page-stack">
    <section className="content-card glass-panel module-section">
      <h2>{item.filename}</h2>
      {item.mime.startsWith("image/") ? <Image src={src} alt={item.filename} width={800} height={600}
        unoptimized style={{ width: "100%", height: "auto", objectFit: "contain" }} />
        : item.mime.startsWith("audio/") ? <audio controls preload="metadata" src={src} />
        : item.mime === "application/pdf" ? <FilePdfPreview src={src} locale={locale} />
        : <p>{fa ? "برای این نوع فایل پیش‌نمایش امن وجود ندارد." : "No safe preview for this file type."}</p>}
      <p><a className="secondary-button" href={src} download={item.filename}>{fa ? "دریافت فایل" : "Download file"}</a></p>
      <form className="module-form" onSubmit={save}>
        <label className="field-label" htmlFor="file-name">{fa ? "نام فایل" : "Filename"}</label>
        <input id="file-name" name="filename" defaultValue={item.filename} required maxLength={160} disabled={!ready || busy} />
        <label className="field-label" htmlFor="file-tags">{fa ? "برچسب‌ها، جداشده با ویرگول" : "Tags, separated by commas"}</label>
        <input id="file-tags" name="tags" defaultValue={item.tags.join(", ")} disabled={!ready || busy} />
        <button className="primary-button" type="submit" disabled={!ready || busy}>{fa ? "ذخیره" : "Save"}</button>
      </form>
      {error && <p className="form-error" role="alert">{error}</p>}
    </section>
    <RelatedItems source={{ type: "file", id: item.id }} locale={locale} initial={links} />
  </div>;
}
