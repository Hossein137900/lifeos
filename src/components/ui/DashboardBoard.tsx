"use client";


import { GlassSelect } from "@/src/components/ui/GlassSelect";
import { newOperationId } from "@/src/core/ids/operation-id";
import Link from "next/link";
import Image from "next/image";
import { useEffect, useState } from "react";
import { BookOpen, CalendarDays, ListTodo, Target } from "lucide-react";
import type { Locale } from "@/src/i18n/text";
import type { Widget, WidgetId } from "@/src/modules/dashboard/widgets";
import { visualArt, type VisualArt } from "@/src/design/visuals";

type Module = { id: string; fa: string; en: string; route: string | null };
type Config = { widgets: Widget[]; version: number; enabledModules: string[]; availableModules: Module[];
  mode: { id: string; nameFa: string; nameEn: string; shortcuts: string[]; notificationPolicy: string };
  summary: { todayTasks: number; weekTasks: number; weekEvents: number; today: string } };
type Data = { status: "ready" | "empty" | "blocked"; lines: string[]; href: string;
  source?: { label: string; url: string } };
const titles: Record<WidgetId, { fa: string; en: string }> = {
  today: { fa: "کارهای امروز", en: "Today's tasks" }, next: { fa: "رویداد بعدی", en: "Next event" },
  weather: { fa: "آب‌وهوا", en: "Weather" }, market: { fa: "بازار", en: "Market" },
  budget: { fa: "بودجه", en: "Budget" }, habits: { fa: "عادت‌ها", en: "Habits" },
  reading: { fa: "ادامهٔ مطالعه", en: "Continue reading" },
};
const moduleFor: Record<WidgetId, string> = { today: "F06", next: "F08", weather: "F17", market: "F13",
  budget: "F15", habits: "F10", reading: "F18" };
const allWidgets = Object.keys(titles) as WidgetId[];
const widgetArt: Record<WidgetId, VisualArt> = {
  today: "tasks", next: "journey", weather: "mountain", market: "finance",
  budget: "finance", habits: "calendar", reading: "library",
};
const highlights = [
  { route: "tasks", art: "tasks", icon: ListTodo, fa: "کارها", en: "Tasks", faHint: "امروز را بساز", enHint: "Shape your day" },
  { route: "goals", art: "goals", icon: Target, fa: "هدف‌ها", en: "Goals", faHint: "مسیر پیشرفت", enHint: "See your progress" },
  { route: "calendar", art: "calendar", icon: CalendarDays, fa: "تقویم", en: "Calendar", faHint: "رویدادهای پیش رو", enHint: "What's ahead" },
  { route: "library", art: "library", icon: BookOpen, fa: "کتابخانه", en: "Library", faHint: "ادامهٔ مطالعه", enHint: "Keep reading" },
] as const;

function WidgetCard({ id, size, locale }: { id: WidgetId; size: Widget["size"]; locale: Locale }) {
  const fa = locale === "fa";
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/dashboard/widgets/${id}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => { if (!response.ok) throw new Error("WIDGET_UNAVAILABLE"); return response.json(); })
      .then((value: Data) => { setData(value); setError(""); })
      .catch((reason) => { if (reason.name !== "AbortError") setError("WIDGET_UNAVAILABLE"); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [id, refresh]);
  return <section className={`content-card glass-panel dashboard-widget dashboard-widget-${size}`} aria-busy={loading}>
    <div className="dashboard-widget-art" aria-hidden="true"><Image src={visualArt[widgetArt[id]]} alt=""
      fill sizes="(max-width: 760px) 100vw, (max-width: 1200px) 50vw, 42vw" /></div>
    <div className="section-heading"><h2>{titles[id][locale]}</h2>
      <button className="text-link" type="button" onClick={() => { setLoading(true); setData(null); setRefresh((n) => n + 1); }}>
        {fa ? "تازه‌سازی" : "Refresh"}</button></div>
    {loading ? <p role="status">{fa ? "در حال بارگذاری…" : "Loading…"}</p>
      : error ? <p role="alert">{fa ? "بارگذاری ناموفق بود." : "Could not load this widget."}</p>
      : data?.status === "blocked" ? <p>{fa ? "ماژول یا اتصال این بخش غیرفعال است." : "This module or connection is disabled."}</p>
      : data?.status === "empty" ? <p className="empty-message">{fa ? "هنوز داده‌ای نیست." : "Nothing here yet."}</p>
      : <ul>{data?.lines.map((line, index) => <li key={`${line}-${index}`}>{line}</li>)}</ul>}
    {data?.status === "ready" && data.source && <p><small>{fa ? "منبع: " : "Source: "}
      <a href={data.source.url} target="_blank" rel="noreferrer">{data.source.label}</a></small></p>}
    {data?.href && <Link className="text-link" href={`/${locale}/${data.href}`}>{fa ? "باز کردن" : "Open"}</Link>}
  </section>;
}

export function DashboardBoard({ locale, initial }: { locale: Locale; initial: Config }) {
  const fa = locale === "fa";
  const [widgets, setWidgets] = useState(initial.widgets);
  const [enabled, setEnabled] = useState(initial.enabledModules);
  const [version, setVersion] = useState(initial.version);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const visible = widgets.filter((item) => enabled.includes(moduleFor[item.id]));
  function move(index: number, direction: -1 | 1) {
    const next = index + direction;
    if (next < 0 || next >= widgets.length) return;
    setWidgets((current) => { const changed = [...current]; [changed[index], changed[next]] = [changed[next], changed[index]];
      return changed; });
  }
  async function save() {
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/dashboard", { method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ widgets, enabledModules: enabled, expectedVersion: version, operationId: newOperationId() }) });
      if (!response.ok) throw new Error((await response.json()).error ?? "SAVE_FAILED");
      const data: { version: number } = (await response.json()).value;
      setVersion(data.version); setEditing(false);
      setNotice(fa ? "چیدمان ذخیره شد." : "Layout saved.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "SAVE_FAILED"); }
    finally { setBusy(false); }
  }
  return <div className="page-stack dashboard-home">
    <section className="hero-panel glass-panel dashboard-hero">
      <div className="dashboard-hero-art" aria-hidden="true"><Image src={visualArt.mountain} alt=""
        fill preload fetchPriority="high" sizes="(max-width: 760px) 100vw, 75vw" /></div>
      <div className="hero-copy">
      <span className="eyebrow">{new Date(`${initial.summary.today}T12:00:00Z`).toLocaleDateString(fa ? "fa-IR-u-ca-persian" : "en-US")}</span>
      <h1>{fa ? "داشبورد زندگی" : "Your dashboard"}</h1>
      <p>{fa ? "حالت فعال:" : "Active mode:"} {fa ? initial.mode.nameFa : initial.mode.nameEn}</p>
      <p>{fa ? `امروز ${initial.summary.todayTasks} کار باز؛ این هفته ${initial.summary.weekTasks} کار و ${initial.summary.weekEvents} رویداد.`
        : `${initial.summary.todayTasks} open tasks today; ${initial.summary.weekTasks} tasks and ${initial.summary.weekEvents} events this week.`}</p>
      <div className="module-actions"><Link className="primary-button" href={`/${locale}/quick-add`}>
        {fa ? "ثبت سریع" : "Quick add"}</Link>
        <Link className="secondary-button" href={`/${locale}/modes`}>{fa ? "حالت‌ها" : "Modes"}</Link>
        <button className="secondary-button" type="button" onClick={() => setEditing((value) => !value)}>
          {editing ? fa ? "بستن ویرایش" : "Close editor" : fa ? "ویرایش داشبورد" : "Edit dashboard"}</button></div>
    </div></section>
    <nav className="dashboard-highlights" aria-label={fa ? "بخش‌های اصلی" : "Featured sections"}>
      {highlights.map(({ route, art, icon: Icon, fa: titleFa, en: titleEn, faHint, enHint }) =>
        <Link key={route} href={`/${locale}/${route}`} className="dashboard-highlight glass-panel">
          <Image src={visualArt[art]} alt="" fill sizes="(max-width: 640px) 50vw, (max-width: 1050px) 45vw, 22vw" />
          <span className="dashboard-highlight-shade" aria-hidden="true" />
          <span className="dashboard-highlight-copy"><span className="dashboard-highlight-icon"><Icon size={18} /></span>
            <strong>{fa ? titleFa : titleEn}</strong><small>{fa ? faHint : enHint}</small></span>
        </Link>)}
    </nav>
    {initial.mode.shortcuts.length > 0 && <nav className="module-actions" aria-label={fa ? "میانبرهای حالت" : "Mode shortcuts"}>
      {initial.mode.shortcuts.map((id) => { const entry = initial.availableModules.find((item) => item.id === id);
        return entry?.route && enabled.includes(id) ? <Link className="secondary-button" key={id}
          href={`/${locale}/${entry.route}`}>{entry[locale]}</Link> : null; })}</nav>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {editing && initial.mode.id !== "default" && <p className="content-card glass-panel">
      {fa ? "چیدمان این حالت از صفحهٔ حالت‌ها تعیین می‌شود. برای ویرایش چیدمان اصلی، حالت پیش‌فرض را فعال کنید."
        : "This mode's layout is set in Modes. Activate Default to edit the main layout."}</p>}
    {editing && initial.mode.id === "default" && <section className="content-card glass-panel module-section">
      <h2>{fa ? "ویجت‌ها و ماژول‌ها" : "Widgets and modules"}</h2>
      <p>{fa ? "با دکمه‌ها ترتیب را تغییر دهید؛ اندازه و نمایش را نیز انتخاب کنید."
        : "Use buttons to change order, size and visibility."}</p>
      <div className="item-list">{allWidgets.map((id) => {
        const index = widgets.findIndex((item) => item.id === id);
        return <div className="list-row" key={id}><strong>{titles[id][locale]}</strong>
          <label><input type="checkbox" checked={index >= 0} onChange={(event) =>
            setWidgets((current) => event.target.checked ? [...current, { id, size: "small" }] : current.filter((item) => item.id !== id))} />
            {fa ? "نمایش" : "Show"}</label>
          {index >= 0 && <><GlassSelect aria-label={fa ? "اندازه" : "Size"} value={widgets[index].size}
            onChange={(event) => setWidgets((current) => current.map((item) => item.id === id ?
              { ...item, size: event.target.value as Widget["size"] } : item))}>
              <option value="small">{fa ? "کوچک" : "Small"}</option><option value="wide">{fa ? "پهن" : "Wide"}</option>
            </GlassSelect><button type="button" className="secondary-button" disabled={index === 0}
              onClick={() => move(index, -1)} aria-label={`${titles[id][locale]} ${fa ? "بالاتر" : "move up"}`}>↑</button>
            <button type="button" className="secondary-button" disabled={index === widgets.length - 1}
              onClick={() => move(index, 1)} aria-label={`${titles[id][locale]} ${fa ? "پایین‌تر" : "move down"}`}>↓</button></>}
        </div>;
      })}</div>
      <h3>{fa ? "ماژول‌های فعال" : "Enabled modules"}</h3>
      <div className="module-actions">{initial.availableModules.filter((item) => !["F02", "F25"].includes(item.id))
        .map((item) => <label key={item.id}><input type="checkbox" checked={enabled.includes(item.id)}
          onChange={(event) => setEnabled((current) => event.target.checked ? [...current, item.id] :
            current.filter((id) => id !== item.id))} />{item[locale]}</label>)}</div>
      <button className="primary-button" type="button" disabled={busy} onClick={() => void save()}>
        {busy ? fa ? "در حال ذخیره…" : "Saving…" : fa ? "ذخیرهٔ چیدمان" : "Save layout"}</button>
    </section>}
    <div className="dashboard-grid">{visible.map((item) => <WidgetCard key={item.id} id={item.id}
      size={item.size} locale={locale} />)}</div>
    {!visible.length && <p className="empty-message">{fa ? "ویجتی فعال نیست. از ویرایش داشبورد اضافه کنید."
      : "No active widgets. Add one in the dashboard editor."}</p>}
  </div>;
}
