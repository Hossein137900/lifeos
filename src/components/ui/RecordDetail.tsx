"use client";


import { GlassSelect } from "@/src/components/ui/GlassSelect";
import { newOperationId } from "@/src/core/ids/operation-id";
import Link from "next/link";
import { useState } from "react";
import type { Locale } from "@/src/i18n/text";
import type { Field } from "@/src/modules/collections/service";
import type { UploadedFile } from "./FileUploader";
import { useHydrated } from "./useHydrated";

export type RecordItem = { id: string; collectionId: string; title: string;
  values: Record<string, string | null>; version: number; schemaVersion: number };
export type CollectionItem = { id: string; name: string; fields: Field[];
  version: number; schemaVersion: number };
export function RecordForm({ locale, fields, files, initial, onSave }: { locale: Locale; fields: Field[];
  files: UploadedFile[]; initial?: RecordItem;
  onSave: (title: string, values: Record<string, string | null>) => Promise<void> }) {
  const fa = locale === "fa";
  const ready = useHydrated();
  const [title, setTitle] = useState(initial?.title ?? "");
  const [values, setValues] = useState<Record<string, string | null>>(initial?.values ?? {});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try { await onSave(title, values); if (!initial) { setTitle(""); setValues({}); } }
    catch (reason) { setError(reason instanceof Error ? reason.message : "SAVE_FAILED"); }
    finally { setBusy(false); }
  }
  return <form className="module-form" onSubmit={submit}>
    {error && <p className="form-error" role="alert">{error}</p>}
    <label className="field-label" htmlFor="record-title">{fa ? "عنوان" : "Title"}</label>
    <input id="record-title" value={title} disabled={!ready} onChange={(event) => setTitle(event.target.value)} required maxLength={160} />
    {fields.filter((field) => !field.retired).map((field) => <div key={field.key}>
      <label className="field-label" htmlFor={`record-${field.key}`}>{field.label}{field.required ? " *" : ""}</label>
      {field.type === "select" || field.type === "status" ? <GlassSelect id={`record-${field.key}`} disabled={!ready}
        value={values[field.key] ?? ""} required={field.required} onChange={(event) =>
          setValues((current) => ({ ...current, [field.key]: event.target.value || null }))}>
        <option value="">{fa ? "انتخاب" : "Select"}</option>{field.options.map((option) =>
          <option value={option} key={option}>{option}</option>)}</GlassSelect>
        : field.type === "file" ? <GlassSelect id={`record-${field.key}`} disabled={!ready} value={values[field.key] ?? ""}
          required={field.required} onChange={(event) => setValues((current) =>
            ({ ...current, [field.key]: event.target.value || null }))}>
          <option value="">{fa ? "انتخاب فایل" : "Select file"}</option>{files.map((file) =>
            <option value={file.id} key={file.id}>{file.filename}</option>)}</GlassSelect>
          : <input id={`record-${field.key}`} type={field.type === "date" ? "date" : "text"} disabled={!ready}
            dir={field.type === "number" || field.type === "date" ? "ltr" : undefined}
            inputMode={field.type === "number" ? "decimal" : undefined} required={field.required}
            value={values[field.key] ?? ""} onChange={(event) => setValues((current) =>
              ({ ...current, [field.key]: event.target.value || null }))} maxLength={field.type === "text" ? 2000 : undefined} />}
    </div>)}
    <button className="primary-button" disabled={!ready || busy || !title.trim()}>{busy ? fa ? "در حال ذخیره…" : "Saving…"
      : fa ? "ذخیرهٔ رکورد" : "Save record"}</button>
  </form>;
}
export function RecordDetail({ locale, collection, initial, files }: { locale: Locale;
  collection: CollectionItem; initial: RecordItem; files: UploadedFile[] }) {
  const fa = locale === "fa";
  const ready = useHydrated();
  const [record, setRecord] = useState(initial);
  const [notice, setNotice] = useState("");
  async function save(title: string, values: Record<string, string | null>) {
    const response = await fetch(`/api/records/${record.id}`, { method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, values, expectedVersion: record.version, operationId: newOperationId() }) });
    if (!response.ok) throw new Error((await response.json()).error ?? "SAVE_FAILED");
    setRecord((await response.json()).value); setNotice(fa ? "رکورد ذخیره شد." : "Record saved.");
  }
  return <section className="content-card glass-panel module-section">
    <Link href={`/${locale}/collections/${collection.id}`} className="text-link">← {collection.name}</Link>
    <p>{fa ? "نسخهٔ schema:" : "Schema version:"} {record.schemaVersion}</p>
    {notice && <p role="status">{notice}</p>}
    <RecordForm locale={locale} fields={collection.fields} files={files} initial={record} onSave={save} />
    {ready && collection.fields.some((field) => field.retired && record.values[field.key] !== undefined) && <details>
      <summary>{fa ? "دادهٔ فیلدهای بازنشسته" : "Retired field data"}</summary>
      {collection.fields.filter((field) => field.retired && record.values[field.key] !== undefined)
        .map((field) => <p key={field.key}>{field.label}: <bdi>{record.values[field.key]}</bdi></p>)}</details>}
  </section>;
}
