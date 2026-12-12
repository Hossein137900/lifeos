"use client";


import { GlassSelect } from "@/src/components/ui/GlassSelect";
import { GlassDateInput } from "@/src/components/ui/GlassTemporalInput";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { text, type Locale } from "@/src/i18n/text";
import { useHydrated } from "@/src/components/ui/useHydrated";

type Item = {
  id: string;
  type: "goal" | "task" | "note" | "bookmark" | "file" | "record";
  title: string;
  preview: string;
  updatedAt: string;
};
const route: Record<Item["type"], string> = {
  goal: "goals",
  task: "tasks",
  note: "notes",
  bookmark: "bookmarks",
  file: "files",
  record: "collections/records",
};

export function SearchBox({ locale }: { locale: Locale }) {
  const ready = useHydrated();
  const [query, setQuery] = useState("");
  const [type, setType] = useState("all");
  const [tag, setTag] = useState("");
  const [status, setStatus] = useState("");
  const [from, setFrom] = useState("");
  const [through, setThrough] = useState("");
  const [count, setCount] = useState(0);
  const [results, setResults] = useState<Item[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const moreRequest = useRef<AbortController | null>(null);
  const t = text[locale];
  const searchUrl = useCallback((nextCursor?: string) => {
    const params = new URLSearchParams({ q: query, type });
    if (tag.trim()) params.set("tag", tag.trim());
    if (status) params.set("status", status);
    if (from) params.set("from", from);
    if (through) params.set("through", through);
    if (nextCursor) params.set("cursor", nextCursor);
    return `/api/search?${params}`;
  }, [query, type, tag, status, from, through]);
  function resetSearch() {
    setResults([]); setCursor(null); setCount(0); setLoading(false); setError("");
  }
  useEffect(() => {
    moreRequest.current?.abort();
    if (query.trim().length < 2) {
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setError("");
      try {
        const response = await fetch(
          searchUrl(),
          { signal: controller.signal, cache: "no-store" },
        );
        if (!response.ok) throw new Error();
        const data = await response.json();
        setResults(data.items);
        setCursor(data.nextCursor);
        setCount(data.count);
      } catch {
        if (!controller.signal.aborted)
          setError(
            locale === "fa"
              ? "جست‌وجو در دسترس نیست."
              : "Search is unavailable.",
          );
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, locale, searchUrl]);
  async function more() {
    if (!cursor || loading) return;
    moreRequest.current?.abort();
    const controller = new AbortController();
    moreRequest.current = controller;
    setLoading(true);
    setError("");
    try {
      const response = await fetch(
        searchUrl(cursor),
        { cache: "no-store", signal: controller.signal },
      );
      if (!response.ok) throw new Error();
      const data = await response.json();
      setResults((current) => [...current, ...data.items]);
      setCursor(data.nextCursor);
    } catch {
      if (!controller.signal.aborted) setError(
        locale === "fa"
          ? "بارگذاری نتیجه‌های بعدی انجام نشد."
          : "Could not load more results.",
      );
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }
  const types = [
    { id: "all", fa: "همه", en: "All" },
    { id: "goal", fa: "هدف", en: "Goals" },
    { id: "task", fa: "کار", en: "Tasks" },
    { id: "note", fa: "یادداشت", en: "Notes" },
    { id: "bookmark", fa: "لینک", en: "Links" },
    { id: "file", fa: "فایل", en: "Files" },
    { id: "record", fa: "رکورد", en: "Records" },
  ];
  return (
    <section className="content-card glass-panel module-section">
      <label htmlFor="global-search" className="sr-only">
        {t.search}
      </label>
      <div className="search-field">
        <Search size={19} />
        <input
          id="global-search"
          autoFocus
          disabled={!ready}
          value={query}
          onChange={(event) => { setQuery(event.target.value); resetSearch(); }}
          placeholder={t.searchPlaceholder}
        />
      </div>
      <div
        className="module-actions"
        role="group"
        aria-label={locale === "fa" ? "نوع نتیجه" : "Result type"}
      >
        {types.map((item) => (
          <button
            key={item.id}
            className={
              type === item.id ? "module-chip selected" : "module-chip"
            }
            type="button"
            onClick={() => { setType(item.id); resetSearch(); }}
          >
            {locale === "fa" ? item.fa : item.en}
          </button>
        ))}
      </div>
      <div className="module-grid-two">
        <label className="field-label">{locale === "fa" ? "برچسب" : "Tag"}
          <input value={tag} maxLength={40} onChange={(event) => { setTag(event.target.value); resetSearch(); }} />
        </label>
        <label className="field-label">{locale === "fa" ? "وضعیت" : "Status"}
          <GlassSelect value={status} onChange={(event) => { setStatus(event.target.value); resetSearch(); }}>
            <option value="">{locale === "fa" ? "همه" : "All"}</option>
            <option value="open">{locale === "fa" ? "باز" : "Open"}</option>
            <option value="done">{locale === "fa" ? "انجام‌شده" : "Done"}</option>
            <option value="unread">{locale === "fa" ? "خوانده‌نشده" : "Unread"}</option>
            <option value="reading">{locale === "fa" ? "در حال خواندن" : "Reading"}</option>
            <option value="read">{locale === "fa" ? "خوانده‌شده" : "Read"}</option>
            <option value="ready">{locale === "fa" ? "آماده" : "Ready"}</option>
          </GlassSelect>
        </label>
        <label className="field-label">{locale === "fa" ? "از تاریخ" : "From date"}
          <GlassDateInput type="date" value={from} onChange={(event) => { setFrom(event.target.value); resetSearch(); }} />
        </label>
        <label className="field-label">{locale === "fa" ? "تا تاریخ" : "Through date"}
          <GlassDateInput type="date" value={through} min={from || undefined}
            onChange={(event) => { setThrough(event.target.value); resetSearch(); }} />
        </label>
      </div>
      <p className="empty-message">
        {locale === "fa"
          ? "عنوان‌ها، متن یادداشت، لینک‌ها، نام فایل و رکوردهای شخصی جست‌وجو می‌شوند؛ محتوای فایل‌ها جست‌وجو نمی‌شود."
          : "Search covers titles, note text, links, file names and personal records; file contents are not indexed."}
      </p>
      {query.trim().length >= 2 && !loading && !error && <p role="status">
        {locale === "fa" ? `${count} نتیجه` : `${count} results`}</p>}
      {loading && (
        <p role="status" className="empty-message">
          {t.saving}
        </p>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {query.trim().length >= 2 && (
        <div className="search-results">
          {results.map((item) => (
            <Link
              className="list-row"
              href={`/${locale}/${route[item.type]}/${item.id}`}
              key={`${item.type}:${item.id}`}
            >
              <span className="row-main">
                <strong>{item.title}</strong>
                <small>{item.preview}</small>
              </span>
              <span className="row-arrow">{item.type}</span>
            </Link>
          ))}
          {!results.length && !loading && (
            <p className="empty-message">{t.noResults}</p>
          )}
          {cursor && (
            <button
              className="secondary-button"
              type="button"
              disabled={loading}
              onClick={() => void more()}
            >
              {locale === "fa" ? "نتیجه‌های بیشتر" : "Load more"}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
