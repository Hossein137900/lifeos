"use client";

import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { text, type Locale } from "@/src/i18n/text";

type Item = { id: string; title: string; description?: string };

export function SearchBox({ locale }: { locale: Locale }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ goals: Item[]; tasks: Item[] }>({ goals: [], tasks: [] });
  const [loading, setLoading] = useState(false);
  const t = text[locale];
  useEffect(() => {
    if (query.trim().length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const response = await fetch(`/api/search?q=${encodeURIComponent(query)}`, { signal: controller.signal, cache: "no-store" });
        if (response.ok) setResults(await response.json());
      } catch {
        // A new query aborts the previous request; the next request owns the results.
      } finally { if (!controller.signal.aborted) setLoading(false); }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query]);
  return <section className="content-card glass-panel"><label htmlFor="global-search" className="sr-only">{t.search}</label><div className="search-field"><Search size={19}/><input id="global-search" autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t.searchPlaceholder}/></div>{loading && <p className="empty-message">{t.saving}</p>}{query.length >= 2 && !loading && <div className="search-results"><h2>{t.goals}</h2>{results.goals.map((goal) => <div className="list-row" key={goal.id}><span className="task-ring"/><span className="row-main"><strong>{goal.title}</strong><small>{goal.description}</small></span></div>)}<h2>{t.openTasks}</h2>{results.tasks.map((task) => <div className="list-row" key={task.id}><span className="task-ring"/><span className="row-main"><strong>{task.title}</strong></span></div>)}{!results.goals.length && !results.tasks.length && <p className="empty-message">{t.noResults}</p>}</div>}</section>;
}
