"use client";

import { toastFetch } from "@/src/components/ui/toast";


import { GlassSelect } from "@/src/components/ui/GlassSelect";
import { newOperationId } from "@/src/core/ids/operation-id";
import { useState } from "react";
import type { Locale } from "@/src/i18n/text";
import { useHydrated } from "./useHydrated";

type Symbol = "usd" | "gold_18" | "usdt" | "coin_emami";
type Quote = { symbol: Symbol; value: string; unit: string; market: string; provider: string;
  providerStatus: "live" | "stale"; sourceTimestamp: string; fetchedAt: string };
type Alert = { id: string; symbol: Symbol; direction: "above" | "below"; threshold: string;
  currency: string; active: boolean; lastTriggeredAt: string | null; version: number };
type History = { symbol: Symbol; value: string; unit: string; sourceTimestamp: string };
type Overview = { state: "blocked" | "live" | "cached" | "stale" | "error";
  provider: "nerkhara" | "arzhaam"; watchlist: Symbol[]; quotes: Quote[]; alerts: Alert[]; history: History[] };
const assets: Record<Symbol, { fa: string; en: string }> = {
  usd: { fa: "دلار آزاد", en: "Free-market USD" },
  gold_18: { fa: "طلای ۱۸ عیار / گرم", en: "18K gold / gram" },
  usdt: { fa: "تتر", en: "Tether" },
  coin_emami: { fa: "سکه امامی", en: "Emami coin" },
};
async function send(url: string, method: string, value: unknown) {
  const response = await toastFetch(url, { method, headers: { "Content-Type": "application/json" },
    body: JSON.stringify(value) });
  if (!response.ok) throw new Error((await response.json()).error || "SAVE_FAILED");
}
export function MarketBoard({ locale, initial }: { locale: Locale; initial: Overview }) {
  const fa = locale === "fa";
  const ready = useHydrated();
  const [overview, setOverview] = useState(initial);
  const [selected, setSelected] = useState<Symbol[]>(initial.watchlist);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function reload() {
    const response = await toastFetch("/api/market", { cache: "no-store" });
    if (!response.ok) throw new Error("REFRESH_FAILED");
    setOverview(await response.json());
  }
  async function saveWatchlist() {
    setBusy(true); setError(""); setNotice("");
    try { await send("/api/market/watchlist", "PUT", { symbols: selected,
      operationId: newOperationId() }); await reload();
      setNotice(fa ? "فهرست پیگیری ذخیره شد." : "Watchlist saved."); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "SAVE_FAILED"); }
    finally { setBusy(false); }
  }
  async function createAlert(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    const form = event.currentTarget; const data = new FormData(form);
    try { await send("/api/market/alerts", "POST", { symbol: data.get("symbol"),
      direction: data.get("direction"), threshold: data.get("threshold"),
      operationId: newOperationId() }); await reload(); form.reset();
      setNotice(fa ? "هشدار ذخیره شد." : "Alert saved."); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "SAVE_FAILED"); }
    finally { setBusy(false); }
  }
  async function toggle(alert: Alert) {
    setBusy(true); setError("");
    try { await send(`/api/market/alerts/${alert.id}`, "PATCH", { active: !alert.active,
      expectedVersion: alert.version, operationId: newOperationId() }); await reload(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "SAVE_FAILED"); }
    finally { setBusy(false); }
  }
  const status = overview.state === "blocked" ? fa ? "اتصال بازار تنظیم نشده است؛ قیمت زنده نمایش داده نمی‌شود."
    : "Market connection is not configured; no live quote is shown."
    : overview.state === "error" ? fa ? "منبع نرخ در دسترس نیست." : "Rate provider is unavailable."
    : overview.state === "stale" ? fa ? "دادهٔ قدیمی؛ برای تصمیم معاملاتی استفاده نکنید." : "Stale data; do not use for trading."
    : overview.state === "cached" ? fa ? "دادهٔ ذخیره‌شده" : "Cached data" : fa ? "دادهٔ تازه از منبع" : "Fresh provider data";
  return <div className="page-stack">
    {error && <p className="form-error" role="alert">{fa ? `خطا: ${error}` : `Error: ${error}`}</p>}
    {notice && <p role="status">{notice}</p>}
    <section className="content-card glass-panel module-section">
      <h2>{fa ? "نرخ‌ها" : "Rates"}</h2><p role="status">{status}</p>
      <p>{fa ? "منبع: " : "Source: "}<a href={overview.provider === "nerkhara"
        ? "https://nerkhara.com" : "https://arzhaam.ir/docs"} target="_blank" rel="noreferrer">
        {overview.provider === "nerkhara" ? "NerkhAra" : "Arzhaam"}</a>
        {fa ? "؛ همهٔ قیمت‌ها تومان‌اند. دلار آزاد، تتر و نرخ رسمی یکسان نیستند. زمان منبع و زمان دریافت کنار هر نرخ آمده است."
          : ". All prices are in toman. Free-market USD, USDT and official USD are different markets. Source and fetch times appear with each rate."}</p>
      {overview.quotes.length ? <div className="item-list">{overview.quotes.map((item) =>
        <div className="list-row" key={item.symbol}><span className="row-main"><strong>{assets[item.symbol][locale]}</strong>
          <small>{item.market} · {item.providerStatus} · {fa ? "زمان منبع" : "Source time"}:
            {new Date(item.sourceTimestamp).toLocaleString(fa ? "fa-IR" : "en-US")}</small>
          <small>{fa ? "دریافت‌شده" : "Fetched"}: {new Date(item.fetchedAt).toLocaleString(fa ? "fa-IR" : "en-US")}</small></span>
          <bdi>{item.value} {item.unit}</bdi></div>)}</div>
        : <p className="empty-message">{fa ? "هنوز نرخی از منبع دریافت نشده است." : "No provider quote is available yet."}</p>}
      <button className="secondary-button" type="button" disabled={!ready || busy} onClick={() => void reload().catch(() =>
        setError(fa ? "دریافت نرخ‌ها انجام نشد." : "Could not refresh rates."))}>
        {fa ? "تازه‌سازی" : "Refresh"}</button>
    </section>
    <section className="content-card glass-panel module-section">
      <h2>{fa ? "فهرست پیگیری" : "Watchlist"}</h2>
      <div className="module-actions">{(Object.keys(assets) as Symbol[]).map((symbol) =>
        <label key={symbol}><input type="checkbox" checked={selected.includes(symbol)} disabled={!ready || busy}
          onChange={(event) => setSelected((current) => event.target.checked ? [...current, symbol]
            : current.filter((value) => value !== symbol))} />{assets[symbol][locale]}</label>)}</div>
      <button className="primary-button" type="button" disabled={!ready || busy || !selected.length} onClick={() => void saveWatchlist()}>
        {fa ? "ذخیرهٔ فهرست" : "Save watchlist"}</button>
    </section>
    <section className="content-card glass-panel module-section">
      <h2>{fa ? "هشدار قیمت" : "Price alerts"}</h2>
      <p>{fa ? "هشدار فقط پس از عبور نرخ تازه و معتبر از آستانه و با فاصلهٔ زمانی صادر می‌شود."
        : "Alerts trigger only when a fresh valid rate crosses a threshold with cooldown."}</p>
      <form className="module-form" onSubmit={createAlert}>
        <label className="field-label" htmlFor="alert-symbol">{fa ? "دارایی" : "Asset"}</label>
        <GlassSelect id="alert-symbol" name="symbol" disabled={!ready || busy}>{(Object.keys(assets) as Symbol[]).map((symbol) =>
          <option value={symbol} key={symbol}>{assets[symbol][locale]}</option>)}</GlassSelect>
        <label className="field-label" htmlFor="alert-direction">{fa ? "جهت عبور" : "Crossing direction"}</label>
        <GlassSelect id="alert-direction" name="direction" disabled={!ready || busy}><option value="above">{fa ? "بالاتر از" : "Above"}</option>
          <option value="below">{fa ? "پایین‌تر از" : "Below"}</option></GlassSelect>
        <label className="field-label" htmlFor="alert-threshold">{fa ? "آستانه به تومان" : "Threshold in toman"}</label>
        <input id="alert-threshold" name="threshold" type="text" inputMode="numeric" required disabled={!ready || busy} />
        <button className="primary-button" type="submit" disabled={!ready || busy}>{fa ? "افزودن هشدار" : "Add alert"}</button>
      </form>
      {overview.alerts.length ? <div className="item-list">{overview.alerts.map((item) =>
        <div className="list-row" key={item.id}><span className="row-main"><strong>{assets[item.symbol][locale]}</strong>
          <small>{item.direction} {item.threshold} IRT</small></span><button className="secondary-button" type="button"
          disabled={!ready || busy} onClick={() => void toggle(item)}>{item.active ? fa ? "خاموش" : "Disable" : fa ? "روشن" : "Enable"}</button></div>)}</div>
        : <p className="empty-message">{fa ? "هشداری ندارید." : "No alerts yet."}</p>}
    </section>
    <section className="content-card glass-panel module-section"><h2>{fa ? "تاریخچهٔ در دسترس" : "Available history"}</h2>
      {overview.history.length ? <div className="item-list">{overview.history.slice(0, 30).map((item, index) =>
        <div className="list-row" key={`${item.symbol}-${item.sourceTimestamp}-${index}`}>
          <span>{assets[item.symbol][locale]} · {new Date(item.sourceTimestamp).toLocaleString(fa ? "fa-IR" : "en-US")}</span>
          <bdi>{item.value} {item.unit}</bdi></div>)}</div>
        : <p className="empty-message">{fa ? "هنوز تاریخچه‌ای ذخیره نشده است." : "No stored history yet."}</p>}
    </section>
    <p><a href={overview.provider === "nerkhara" ? "https://nerkhara.com/en/api/" : "https://arzhaam.ir/docs"}
      target="_blank" rel="noreferrer">{fa ? "مستندات منبع نرخ" : "Rate provider documentation"}</a></p>
  </div>;
}
