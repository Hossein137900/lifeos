"use client";

import { toastFetch } from "@/src/components/ui/toast";

import { newOperationId } from "@/src/core/ids/operation-id";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { Locale } from "@/src/i18n/text";
import type { EntityRef } from "@/src/core/relations/service";

type LinkedItem = { id: string; version: number; title: string; relationType: string;
  managed?: boolean; other: EntityRef; href: string | null };
type SearchItem = { id: string; title: string; type: "goal" | "task" | "note" | "bookmark" | "file" | "record" };
const entityType = (type: SearchItem["type"]): EntityRef["type"] => type === "record" ? "customRecord" : type;

export function RelatedItems({ source, locale, initial }: { source: EntityRef; locale: Locale; initial: LinkedItem[] }) {
  const [items, setItems] = useState(initial);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchItem[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const fa = locale === "fa";
  useEffect(() => {
    if (query.trim().length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await toastFetch(`/api/search?q=${encodeURIComponent(query)}`, { signal: controller.signal });
        if (!response.ok) return;
        const data = await response.json();
        setResults((data.items as SearchItem[]).filter((item) =>
          entityType(item.type) !== source.type || item.id !== source.id));
      } catch { if (!controller.signal.aborted) setError(fa ? "جست‌وجو در دسترس نیست." : "Search is unavailable."); }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, source.type, source.id, fa]);

  async function reload() {
    const response = await toastFetch(`/api/links?type=${source.type}&id=${source.id}&locale=${locale}`);
    if (response.ok) setItems((await response.json()).items);
  }
  async function attach(item: SearchItem) {
    setBusy(true); setError("");
    try {
      const response = await toastFetch("/api/links", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source, target: { type: entityType(item.type), id: item.id },
          relationType: item.type === "file" ? "attachment" : "related", operationId: newOperationId() }) });
      if (!response.ok) throw new Error();
      await reload(); setQuery(""); setResults([]);
    } catch { setError(fa ? "اتصال انجام نشد." : "Could not connect items."); }
    finally { setBusy(false); }
  }
  async function remove(item: LinkedItem) {
    setBusy(true); setError("");
    try {
      const response = await toastFetch(`/api/links/${item.id}`, { method: "DELETE", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedVersion: item.version }) });
      if (!response.ok) throw new Error();
      setItems((current) => current.filter((value) => value.id !== item.id));
    } catch { setError(fa ? "جداسازی انجام نشد. صفحه را تازه‌سازی کنید." : "Could not disconnect. Refresh the page."); }
    finally { setBusy(false); }
  }
  return <section className="content-card glass-panel module-section">
    <h2>{fa ? "موارد مرتبط" : "Related items"}</h2>
    {items.length ? <div className="item-list">{items.map((item) => <div className="list-row" key={item.id}>
      <span className="row-main">{item.href ? <Link href={item.href}>{item.title}</Link> : <strong>{item.title}</strong>}<small>{item.other.type}</small></span>
      {item.managed ? <small>{fa ? "پیوند رسید" : "Receipt link"}</small> :
        <button type="button" className="secondary-button" disabled={busy}
          onClick={() => void remove(item)}>{fa ? "جداکردن" : "Disconnect"}</button>}
    </div>)}</div> : <p className="empty-message">{fa ? "هنوز مورد مرتبطی نیست." : "No related items yet."}</p>}
    <label className="field-label" htmlFor={`related-search-${source.id}`}>{fa ? "اتصال مورد مرتبط" : "Connect a related item"}</label>
    <input id={`related-search-${source.id}`} value={query} onChange={(event) => { setQuery(event.target.value); setResults([]); }} placeholder={fa ? "نام مورد را جست‌وجو کنید" : "Search by name"}/>
    {results.length > 0 && <div className="item-list">{results.map((item) => <button type="button"
      className="list-row module-result" key={`${item.type}:${item.id}`} disabled={busy}
      onClick={() => void attach(item)}>{item.title}<small>{item.type}</small></button>)}</div>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </section>;
}
