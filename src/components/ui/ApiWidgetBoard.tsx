"use client";

import { toastFetch } from "@/src/components/ui/toast";


import { GlassSelect } from "@/src/components/ui/GlassSelect";
import { newOperationId } from "@/src/core/ids/operation-id";
import { useEffect, useState } from "react";
import type { Locale } from "@/src/i18n/text";
import { adapterPaths } from "@/src/modules/collections/api-widget-config";
import { useHydrated } from "./useHydrated";

type Adapter = keyof typeof adapterPaths;
type Widget = {
  id: string;
  name: string;
  adapter: Adapter;
  path: string;
  display: string;
  refreshMinutes: number;
  cachedValue: string | string[] | null;
  cachedStatus: string | null;
  cachedProviderId: "nerkhara" | "arzhaam" | null;
  cachedSourceTimestamp: string | null;
  cachedUnit: string | null;
  lastFetchedAt: string | null;
  version: number;
};
function Chart({ values, locale }: { values: string[]; locale: Locale }) {
  const numbers = values.map(Number);
  const low = Math.min(...numbers),
    high = Math.max(...numbers);
  const span = Math.max(1, high - low);
  const points = numbers
    .map(
      (value, index) =>
        `${10 + index * 20},${70 - ((value - low) / span) * 60}`,
    )
    .join(" ");
  return (
    <div>
      <svg
        viewBox={`0 0 ${Math.max(20, 20 + (numbers.length - 1) * 20)} 80`}
        role="img"
        aria-label={locale === "fa" ? "نمودار روند" : "Trend chart"}
        className="api-widget-chart"
      >
        <polyline
          points={points}
          fill="none"
          stroke="var(--app-accent)"
          strokeWidth="2"
        />
        {numbers.map((value, index) => (
          <circle
            key={index}
            cx={10 + index * 20}
            cy={70 - ((value - low) / span) * 60}
            r="3"
            fill="var(--app-accent)"
          />
        ))}
      </svg>
      <small dir="ltr">{values.join(" · ")}</small>
    </div>
  );
}
function Preview({ locale, widget }: { locale: Locale; widget: Widget }) {
  const fa = locale === "fa";
  const [data, setData] = useState<
    (Widget & { status: string; value: string | string[] | null }) | null
  >(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    toastFetch(`/api/api-widgets/${widget.id}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("LOAD_FAILED");
        return response.json();
      })
      .then((result) => {
        setData(result);
        setError("");
      })
      .catch((reason) => {
        if (reason.name !== "AbortError") setError("LOAD_FAILED");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [widget.id, refresh]);
  return (
    <div className="list-row">
      <span className="row-main">
        <strong>{widget.name}</strong>
        <small>
          {widget.adapter} · {widget.path} · {fa ? "هر" : "Every"}{" "}
          {widget.refreshMinutes} min
        </small>
        {loading ? (
          <small role="status">{fa ? "در حال بارگذاری…" : "Loading…"}</small>
        ) : error ? (
          <small role="alert">{fa ? "خطا در خواندن" : "Load failed"}</small>
        ) : (
          <>
            <small>{data?.status ?? widget.cachedStatus ?? "empty"}</small>
            {widget.display === "chart" &&
            Array.isArray(data?.value) &&
            data.value.length ? (
              <Chart values={data.value} locale={locale} />
            ) : (
              <small>
                {Array.isArray(data?.value)
                  ? data.value.join(", ")
                  : (data?.value ?? (fa ? "داده‌ای نیست" : "No data"))}
                {widget.adapter === "market" &&
                data?.value !== null &&
                data?.cachedUnit
                  ? ` ${data.cachedUnit}`
                  : ""}
              </small>
            )}
            {widget.adapter === "market" &&
              data?.value !== null &&
              data?.cachedProviderId &&
              data.cachedSourceTimestamp && (
                <small>
                  {fa ? "منبع: " : "Source: "}
                  <a
                    href={
                      data.cachedProviderId === "nerkhara"
                        ? "https://nerkhara.com"
                        : "https://arzhaam.ir/docs"
                    }
                    target="_blank"
                    rel="noreferrer"
                  >
                    {data.cachedProviderId === "nerkhara"
                      ? "NerkhAra"
                      : "Arzhaam"}
                  </a>
                  {" · "}
                  {fa ? "زمان منبع: " : "Source time: "}
                  {new Date(data.cachedSourceTimestamp).toLocaleString(
                    fa ? "fa-IR" : "en-US",
                  )}
                  {data.lastFetchedAt && (
                    <>
                      {" · "}
                      {fa ? "دریافت: " : "Fetched: "}
                      {new Date(data.lastFetchedAt).toLocaleString(
                        fa ? "fa-IR" : "en-US",
                      )}
                    </>
                  )}
                </small>
              )}
          </>
        )}
      </span>
      <button
        className="secondary-button"
        type="button"
        onClick={() => {
          setLoading(true);
          setRefresh((value) => value + 1);
        }}
      >
        {fa ? "تازه‌سازی" : "Refresh"}
      </button>
    </div>
  );
}
export function ApiWidgetBoard({
  locale,
  initial,
}: {
  locale: Locale;
  initial: Widget[];
}) {
  const fa = locale === "fa";
  const ready = useHydrated();
  const [items, setItems] = useState(initial);
  const [name, setName] = useState("");
  const [adapter, setAdapter] = useState<Adapter>("weather");
  const [path, setPath] = useState<string>(adapterPaths.weather[0]);
  const [display, setDisplay] = useState<
    "number" | "status" | "list" | "chart"
  >("number");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function create(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await toastFetch("/api/api-widgets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          adapter,
          path,
          display,
          refreshMinutes: 15,
          operationId: newOperationId(),
        }),
      });
      if (!response.ok)
        throw new Error((await response.json()).error ?? "CREATE_FAILED");
      const saved: { value: Widget } = await response.json();
      setItems((current) => [saved.value, ...current]);
      setName("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "CREATE_FAILED");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="content-card glass-panel module-section">
      <h2>{fa ? "ویجت دادهٔ بیرونی" : "External data widgets"}</h2>
      <p>
        {fa
          ? "فقط اتصال‌های آب‌وهوا و بازارِ تأییدشدهٔ سرور فعال‌اند. آدرس دلخواه برای جلوگیری از درخواست ناامن غیرفعال است."
          : "Only server-approved weather and market adapters are enabled. Arbitrary URLs are disabled for safe outbound requests."}
      </p>
      <p>
        {fa
          ? "کلیدهای provider فقط در سرور نگه‌داری می‌شوند و در این فرم نمایش داده نمی‌شوند."
          : "Provider keys stay on the server and are not exposed in this form."}
      </p>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <form className="module-form" onSubmit={create}>
        <label className="field-label" htmlFor="api-widget-name">
          {fa ? "نام" : "Name"}
        </label>
        <input
          id="api-widget-name"
          disabled={!ready}
          value={name}
          onChange={(event) => setName(event.target.value)}
          required
          maxLength={80}
        />
        <label className="field-label" htmlFor="api-widget-adapter">
          {fa ? "اتصال" : "Adapter"}
        </label>
        <GlassSelect
          id="api-widget-adapter"
          disabled={!ready}
          value={adapter}
          onChange={(event) => {
            const next = event.target.value as Adapter;
            setAdapter(next);
            setPath(adapterPaths[next][0]);
            setDisplay("number");
          }}
        >
          {Object.keys(adapterPaths).map((value) => (
            <option value={value} key={value}>
              {value}
            </option>
          ))}
        </GlassSelect>
        <label className="field-label" htmlFor="api-widget-path">
          {fa ? "داده" : "Data path"}
        </label>
        <GlassSelect
          id="api-widget-path"
          disabled={!ready}
          value={path}
          onChange={(event) => {
            setPath(event.target.value);
            setDisplay(
              event.target.value === "daily.temperature_2m_max"
                ? "list"
                : "number",
            );
          }}
        >
          {adapterPaths[adapter].map((value) => (
            <option value={value} key={value}>
              {value}
            </option>
          ))}
        </GlassSelect>
        <label className="field-label" htmlFor="api-widget-display">
          {fa ? "نمایش" : "Display"}
        </label>
        <GlassSelect
          id="api-widget-display"
          disabled={!ready}
          value={display}
          onChange={(event) => setDisplay(event.target.value as typeof display)}
        >
          {adapter === "weather" && path === "daily.temperature_2m_max" ? (
            <>
              <option value="list">{fa ? "فهرست" : "List"}</option>
              <option value="chart">{fa ? "نمودار" : "Chart"}</option>
            </>
          ) : (
            <>
              <option value="number">{fa ? "عدد" : "Number"}</option>
              <option value="status">{fa ? "وضعیت" : "Status"}</option>
            </>
          )}
        </GlassSelect>
        <button
          className="primary-button"
          disabled={!ready || busy || name.trim().length < 2}
        >
          {fa ? "ساخت ویجت" : "Create widget"}
        </button>
      </form>
      {items.length ? (
        <div className="item-list">
          {items.map((item) => (
            <Preview key={item.id} locale={locale} widget={item} />
          ))}
        </div>
      ) : (
        <p className="empty-message">
          {fa ? "ویجتی ندارید." : "No widgets yet."}
        </p>
      )}
    </section>
  );
}
