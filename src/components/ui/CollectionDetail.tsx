"use client";

import { toastFetch } from "@/src/components/ui/toast";


import { GlassSelect } from "@/src/components/ui/GlassSelect";
import { newOperationId } from "@/src/core/ids/operation-id";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Locale } from "@/src/i18n/text";
import type { Field } from "@/src/modules/collections/service";
import type { UploadedFile } from "./FileUploader";
import { FieldBuilder } from "./CollectionBoard";
import { RecordForm, type CollectionItem, type RecordItem } from "./RecordDetail";
import { useHydrated } from "./useHydrated";

type Records = { items: RecordItem[]; nextCursor: string | null };
type Preview = { retired: string[]; added: string[]; affectedRecords: number; fields: Field[] };
export function CollectionDetail({ locale, initial, initialRecords, files }: { locale: Locale;
  initial: CollectionItem; initialRecords: Records; files: UploadedFile[] }) {
  const fa = locale === "fa";
  const ready = useHydrated();
  const [collection, setCollection] = useState(initial);
  const [fields, setFields] = useState(initial.fields);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [records, setRecords] = useState(initialRecords.items);
  const [cursor, setCursor] = useState(initialRecords.nextCursor);
  const [query, setQuery] = useState("");
  const [filterField, setFilterField] = useState("");
  const [filterValue, setFilterValue] = useState("");
  const [reloadToken, setReloadToken] = useState(0);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const moreRequest = useRef<AbortController | null>(null);
  const activeFields = collection.fields.filter((field) => !field.retired);
  const selectedField = activeFields.find((field) => field.key === filterField);
  const recordsUrl = useCallback((cursorValue?: string) => {
    const url = new URL(`/api/collections/${collection.id}/records`, location.origin);
    if (query.trim()) url.searchParams.set("q", query.trim());
    if (filterField && filterValue.trim()) {
      url.searchParams.set("field", filterField);
      url.searchParams.set("value", filterValue.trim());
    }
    if (cursorValue) url.searchParams.set("cursor", cursorValue);
    return url;
  }, [collection.id, query, filterField, filterValue]);
  useEffect(() => {
    moreRequest.current?.abort();
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const response = await toastFetch(recordsUrl(),
          { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error("SEARCH_FAILED");
        const data: Records = await response.json();
        setRecords(data.items); setCursor(data.nextCursor); setError("");
      } catch (reason) { if (!controller.signal.aborted && !(reason instanceof Error && reason.name === "AbortError"))
        setError(fa ? "رکوردها بارگذاری نشدند." : "Could not load records."); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [recordsUrl, reloadToken, fa]);
  async function loadMore() {
    if (!cursor || loading) return;
    moreRequest.current?.abort();
    const controller = new AbortController();
    moreRequest.current = controller;
    setLoading(true);
    try { const response = await toastFetch(recordsUrl(cursor), { cache: "no-store", signal: controller.signal });
      if (!response.ok) throw new Error("LOAD_FAILED");
      const data: Records = await response.json();
      setRecords((current) => [...current, ...data.items]);
      setCursor(data.nextCursor); setError("");
    } catch { if (!controller.signal.aborted)
      setError(fa ? "صفحهٔ بعدی بارگذاری نشد." : "Could not load more records."); }
    finally { if (!controller.signal.aborted) setLoading(false); }
  }
  async function saveRecord(title: string, values: Record<string, string | null>) {
    const response = await toastFetch(`/api/collections/${collection.id}/records`, { method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, values, operationId: newOperationId() }) });
    if (!response.ok) throw new Error((await response.json()).error ?? "RECORD_CREATE_FAILED");
    await response.json();
    setReloadToken((current) => current + 1);
    setNotice(fa ? "رکورد ذخیره شد." : "Record saved.");
  }
  async function schemaAction(action: "preview" | "save") {
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await toastFetch(`/api/collections/${collection.id}${action === "preview" ? "/preview" : ""}`,
        { method: action === "preview" ? "POST" : "PATCH", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fields, expectedVersion: collection.version, operationId: newOperationId() }) });
      if (!response.ok) throw new Error((await response.json()).error ?? "SCHEMA_FAILED");
      if (action === "preview") setPreview(await response.json());
      else { const result: { value: CollectionItem } = await response.json();
        setCollection(result.value); setFields(result.value.fields); setPreview(null);
        if (filterField && !result.value.fields.some((field) => field.key === filterField && !field.retired)) {
          setFilterField(""); setFilterValue("");
        }
        setReloadToken((current) => current + 1);
        setNotice(fa ? "نسخهٔ جدید schema ذخیره شد؛ دادهٔ قدیمی حفظ شد." : "Schema saved; old values were retained."); }
    } catch (reason) { setError(reason instanceof Error ? reason.message : "SCHEMA_FAILED"); }
    finally { setBusy(false); }
  }
  return <div className="page-stack">
    {error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <section className="content-card glass-panel module-section"><h2>{fa ? "رکورد تازه" : "New record"}</h2>
      <RecordForm locale={locale} fields={collection.fields} files={files} onSave={saveRecord} />
    </section>
    <section className="content-card glass-panel module-section"><h2>{fa ? "رکوردها" : "Records"}</h2>
      <label className="field-label" htmlFor="record-search">{fa ? "جست‌وجو در مجموعه" : "Search collection"}</label>
      <input id="record-search" value={query} disabled={!ready} onChange={(event) => setQuery(event.target.value)} />
      {activeFields.length > 0 && <div className="module-grid-two">
        <div><label className="field-label" htmlFor="record-filter-field">{fa ? "فیلتر بر پایهٔ فیلد" : "Filter by field"}</label>
          <GlassSelect id="record-filter-field" value={filterField} disabled={!ready} onChange={(event) => {
            setFilterField(event.target.value); setFilterValue(""); }}>
            <option value="">{fa ? "همهٔ فیلدها" : "All fields"}</option>
            {activeFields.map((field) => <option value={field.key} key={field.key}>{field.label}</option>)}
          </GlassSelect></div>
        {selectedField && <div><label className="field-label" htmlFor="record-filter-value">
          {fa ? "مقدار فیلتر" : "Filter value"}</label>
          {selectedField.type === "select" || selectedField.type === "status"
            ? <GlassSelect id="record-filter-value" value={filterValue} disabled={!ready} onChange={(event) => setFilterValue(event.target.value)}>
              <option value="">{fa ? "همه" : "All"}</option>
              {selectedField.options.map((option) => <option value={option} key={option}>{option}</option>)}
            </GlassSelect>
            : selectedField.type === "file"
              ? <GlassSelect id="record-filter-value" value={filterValue} disabled={!ready} onChange={(event) => setFilterValue(event.target.value)}>
                <option value="">{fa ? "همه" : "All"}</option>
                {files.map((file) => <option value={file.id} key={file.id}>{file.filename}</option>)}
              </GlassSelect>
              : <input id="record-filter-value" type={selectedField.type === "date" ? "date" : "text"} disabled={!ready}
                dir={selectedField.type === "number" || selectedField.type === "date" ? "ltr" : undefined}
                inputMode={selectedField.type === "number" ? "decimal" : undefined}
                maxLength={100}
                value={filterValue} onChange={(event) => setFilterValue(event.target.value)} />}</div>}
      </div>}
      {loading && <p role="status">{fa ? "در حال بارگذاری…" : "Loading…"}</p>}
      {records.length ? <div className="item-list">{records.map((item) => <Link className="list-row" key={item.id}
        href={`/${locale}/collections/records/${item.id}`}><span className="row-main"><strong>{item.title}</strong>
          <small>{Object.entries(item.values).filter(([, value]) => value).slice(0, 3)
            .map(([key, value]) => `${key}: ${value}`).join(" · ")}</small></span>↗</Link>)}</div>
        : <p className="empty-message">{fa ? "رکوردی پیدا نشد." : "No records found."}</p>}
      {cursor && <button className="secondary-button" type="button" disabled={!ready || loading}
        onClick={() => void loadMore()}>{fa ? "بیشتر" : "Load more"}</button>}
    </section>
    <section className="content-card glass-panel module-section"><h2>{fa ? "ویرایش ساختار" : "Edit schema"}</h2>
      <p>{fa ? "حذف فیلد آن را از فرم کنار می‌گذارد؛ مقدار رکوردهای قدیمی پاک نمی‌شود."
        : "Retiring a field removes it from forms while preserving old record values."}</p>
      <p>{fa ? "نسخه:" : "Version:"} {collection.schemaVersion}</p>
      <FieldBuilder locale={locale} fields={fields} onChange={(value) => { setFields(value); setPreview(null); }} />
      <div className="module-actions"><button className="secondary-button" type="button" disabled={!ready || busy}
        onClick={() => void schemaAction("preview")}>{fa ? "پیش‌نمایش اثر" : "Preview impact"}</button>
        <button className="primary-button" type="button" disabled={!ready || busy || !preview}
          onClick={() => void schemaAction("save")}>{fa ? "اعمال ساختار" : "Apply schema"}</button></div>
      {preview && <p role="status">{fa ? "فیلد تازه:" : "Added:"} {preview.added.join(", ") || "—"} ·
        {fa ? " کنارگذاشته:" : " Retired:"} {preview.retired.join(", ") || "—"} ·
        {fa ? " رکورد تحت تأثیر:" : " Affected records:"} {preview.affectedRecords}</p>}
    </section>
  </div>;
}
