"use client";

import { toastFetch } from "@/src/components/ui/toast";


import { GlassSelect } from "@/src/components/ui/GlassSelect";
import { newOperationId } from "@/src/core/ids/operation-id";
import Link from "next/link";
import { useState } from "react";
import type { Locale } from "@/src/i18n/text";
import type { Field } from "@/src/modules/collections/service";
import { useHydrated } from "./useHydrated";

type Collection = { id: string; name: string; fields: Field[]; version: number; schemaVersion: number };
export function FieldBuilder({ locale, fields, onChange }: { locale: Locale; fields: Field[];
  onChange: (fields: Field[]) => void }) {
  const fa = locale === "fa";
  const ready = useHydrated();
  const [key, setKey] = useState("");
  const [label, setLabel] = useState("");
  const [type, setType] = useState<Field["type"]>("text");
  const [options, setOptions] = useState("");
  const [required, setRequired] = useState(false);
  return <div className="module-form"><h3>{fa ? "فیلدها" : "Fields"}</h3>
    {fields.map((field) => <div className="list-row" key={field.key}><span className="row-main"><strong>{field.label}</strong>
      <small><bdi>{field.key}</bdi> · {field.type}{field.retired ? fa ? " · بازنشسته" : " · retired" : ""}</small></span>
      {!field.retired && <button className="secondary-button" type="button" disabled={!ready} onClick={() =>
        onChange(fields.filter((item) => item.key !== field.key))}>{fa ? "حذف از فرم" : "Retire"}</button>}</div>)}
    <label className="field-label" htmlFor="field-key">{fa ? "شناسهٔ لاتین" : "Field key"}</label>
    <input id="field-key" dir="ltr" value={key} disabled={!ready} onChange={(event) => setKey(event.target.value)} placeholder="example_field" />
    <label className="field-label" htmlFor="field-label">{fa ? "برچسب" : "Label"}</label>
    <input id="field-label" value={label} disabled={!ready} onChange={(event) => setLabel(event.target.value)} />
    <label className="field-label" htmlFor="field-type">{fa ? "نوع" : "Type"}</label>
    <GlassSelect id="field-type" value={type} disabled={!ready} onChange={(event) => setType(event.target.value as Field["type"])}>
      {(["text", "number", "date", "select", "status", "file"] as const).map((value) =>
        <option value={value} key={value}>{value}</option>)}</GlassSelect>
    {(type === "select" || type === "status") && <><label className="field-label" htmlFor="field-options">
      {fa ? "گزینه‌ها با ویرگول" : "Comma-separated options"}</label>
      <input id="field-options" value={options} disabled={!ready} onChange={(event) => setOptions(event.target.value)} /></>}
    <label><input type="checkbox" checked={required} disabled={!ready} onChange={(event) => setRequired(event.target.checked)} />
      {fa ? "الزامی" : "Required"}</label>
    <button className="secondary-button" type="button" disabled={!ready || !/^[a-z][a-z0-9_]{0,31}$/.test(key) || !label.trim() ||
      fields.some((field) => field.key === key) || fields.length >= 20} onClick={() => {
        onChange([...fields, { key, label: label.trim(), type, required,
          options: options.split(",").map((value) => value.trim()).filter(Boolean), retired: false }]);
        setKey(""); setLabel(""); setOptions(""); setRequired(false);
      }}>{fa ? "افزودن فیلد" : "Add field"}</button>
  </div>;
}
export function CollectionBoard({ locale, initial }: { locale: Locale; initial: Collection[] }) {
  const fa = locale === "fa";
  const ready = useHydrated();
  const [items, setItems] = useState(initial);
  const [name, setName] = useState("");
  const [fields, setFields] = useState<Field[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function create(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try { const response = await toastFetch("/api/collections", { method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, fields, operationId: newOperationId() }) });
      if (!response.ok) throw new Error((await response.json()).error ?? "CREATE_FAILED");
      const saved: { value: Collection } = await response.json();
      setItems((current) => [saved.value, ...current]); setName(""); setFields([]);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "CREATE_FAILED"); }
    finally { setBusy(false); }
  }
  return <div className="page-stack"><section className="content-card glass-panel module-section">
    <h2>{fa ? "ساخت مجموعه" : "Create collection"}</h2>
    <p>{fa ? "هر رکورد عنوان دارد؛ فیلدهای اضافی را شما تعیین می‌کنید." : "Every record has a title; you define its other fields."}</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    <form className="module-form" onSubmit={create}><label className="field-label" htmlFor="collection-name">
      {fa ? "نام مجموعه" : "Collection name"}</label>
      <input id="collection-name" value={name} disabled={!ready} onChange={(event) => setName(event.target.value)} required maxLength={100} />
      <FieldBuilder locale={locale} fields={fields} onChange={setFields} />
      <button className="primary-button" disabled={!ready || busy || name.trim().length < 2}>{fa ? "ساخت" : "Create"}</button></form>
  </section><section className="content-card glass-panel module-section"><h2>{fa ? "مجموعه‌ها" : "Collections"}</h2>
    {items.length ? <div className="item-list">{items.map((item) => <Link className="list-row" key={item.id}
      href={`/${locale}/collections/${item.id}`}><span className="row-main"><strong>{item.name}</strong>
        <small>{item.fields.filter((field) => !field.retired).length} {fa ? "فیلد" : "fields"}</small></span>↗</Link>)}</div>
      : <p className="empty-message">{fa ? "هنوز مجموعه‌ای ندارید." : "No collections yet."}</p>}
  </section></div>;
}
