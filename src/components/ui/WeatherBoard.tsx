"use client";

import { toastFetch } from "@/src/components/ui/toast";

import { newOperationId } from "@/src/core/ids/operation-id";
import { useEffect, useState } from "react";
import type { Locale } from "@/src/i18n/text";
import { useHydrated } from "./useHydrated";

type Location = {
  id: string;
  name: string;
  country: string;
  countryCode: string;
  latitude: number;
  longitude: number;
  timezone: string;
  order: number;
  version: number;
};
type Result = {
  status: "live" | "cached" | "stale" | "blocked" | "error";
  data: unknown;
  fetchedAt: string | null;
  sourceTimestamp: string | null;
};
type Forecast = { location: Location; weather: Result; air: Result };
type Candidate = Omit<Location, "id" | "order" | "version">;
type WeatherData = {
  current: {
    temperature_2m?: number | null;
    relative_humidity_2m?: number | null;
    weather_code?: number | null;
    wind_speed_10m?: number | null;
  };
  hourly: {
    time: number[];
    temperature_2m: (number | null)[];
    precipitation_probability: (number | null)[];
  };
  daily: {
    time: number[];
    temperature_2m_max: (number | null)[];
    temperature_2m_min: (number | null)[];
    precipitation_probability_max: (number | null)[];
  };
};
type AirData = { current: { us_aqi?: number | null; pm2_5?: number | null } };

export function WeatherBoard({
  locale,
  initialLocations,
  defaultLocationId,
  initial,
}: {
  locale: Locale;
  initialLocations: Location[];
  defaultLocationId: string;
  initial: Forecast;
}) {
  const fa = locale === "fa";
  const ready = useHydrated();
  const [locations, setLocations] = useState(initialLocations);
  const [defaultId, setDefaultId] = useState(defaultLocationId);
  const [selected, setSelected] = useState(initial.location.id);
  const [snapshot, setSnapshot] = useState(initial);
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<Candidate[]>([]);
  const [busy, setBusy] = useState(false);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (query.trim().length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const response = await toastFetch(
          `/api/weather/geocode?q=${encodeURIComponent(query)}&locale=${locale}`,
          { signal: controller.signal },
        );
        if (!response.ok) throw new Error();
        const data = await response.json();
        setMatches(data.items);
      } catch {
        if (!controller.signal.aborted) {
          setMatches([]);
          setError(
            fa ? "جست‌وجوی شهر در دسترس نیست." : "City search is unavailable.",
          );
        }
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 350);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [query, locale, fa]);
  async function load(id: string) {
    setBusy(true);
    setError("");
    try {
      const response = await toastFetch(
        `/api/weather/forecast?location=${encodeURIComponent(id)}`,
        { cache: "no-store" },
      );
      if (!response.ok) throw new Error();
      setSnapshot(await response.json());
      setSelected(id);
    } catch {
      setError(fa ? "پیش‌بینی بارگذاری نشد." : "Forecast could not load.");
    } finally {
      setBusy(false);
    }
  }
  async function refreshLocations() {
    const response = await toastFetch("/api/weather/locations", {
      cache: "no-store",
    });
    if (!response.ok) throw new Error("LOCATION_LIST_FAILED");
    const data: { items: Location[]; defaultLocationId: string } =
      await response.json();
    setLocations(data.items);
    setDefaultId(data.defaultLocationId);
    return data;
  }
  async function add(candidate: Candidate) {
    setBusy(true);
    setError("");
    try {
      const response = await toastFetch("/api/weather/locations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...candidate,
          operationId: newOperationId(),
        }),
      });
      if (!response.ok) throw new Error();
      const location: Location = await response.json();
      await refreshLocations();
      setQuery("");
      setMatches([]);
      await load(location.id);
    } catch {
      setError(fa ? "شهر ذخیره نشد." : "Could not save city.");
    } finally {
      setBusy(false);
    }
  }
  async function change(item: Location, action: "up" | "down" | "delete") {
    setBusy(true);
    setError("");
    try {
      const response = await toastFetch(`/api/weather/locations/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          expectedVersion: item.version,
          operationId: newOperationId(),
        }),
      });
      if (!response.ok) throw new Error();
      const listing = await refreshLocations();
      if (action === "delete" && selected === item.id)
        await load(listing.defaultLocationId);
    } catch {
      setError(fa ? "فهرست شهرها تغییر نکرد." : "Could not update cities.");
    } finally {
      setBusy(false);
    }
  }
  async function makeDefault() {
    setBusy(true);
    setError("");
    try {
      const response = await toastFetch("/api/weather/locations/default", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          locationId: selected,
          operationId: newOperationId(),
        }),
      });
      if (!response.ok) throw new Error();
      setDefaultId((await response.json()).defaultLocationId);
    } catch {
      setError(
        fa ? "شهر پیش‌فرض ذخیره نشد." : "Could not save the default city.",
      );
    } finally {
      setBusy(false);
    }
  }
  const weather = snapshot.weather.data as WeatherData | null;
  const air = snapshot.air.data as AirData | null;
  const date = (seconds: number, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(fa ? "fa-IR" : "en-US", {
      ...options,
      timeZone: snapshot.location.timezone,
    }).format(new Date(seconds * 1000));
  const statusText = (result: Result) =>
    result.status === "blocked"
      ? fa
        ? "اتصال Open-Meteo تنظیم نشده است."
        : "Open-Meteo is not configured."
      : result.status === "error"
        ? fa
          ? "داده دریافت نشد."
          : "Data unavailable."
        : result.status === "stale"
          ? fa
            ? "دادهٔ قدیمی؛ اتصال برقرار نشد."
            : "Stale data; provider unavailable."
          : result.status === "cached"
            ? fa
              ? "دادهٔ ذخیره‌شده"
              : "Cached data"
            : fa
              ? "دادهٔ تازه"
              : "Fresh data";
  return (
    <div className="page-stack">
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <section className="content-card glass-panel module-section">
        <h2>{fa ? "شهرها" : "Cities"}</h2>
        <div className="module-actions">
          {locations.map((item) => (
            <button
              key={item.id}
              type="button"
              className={
                selected === item.id ? "module-chip selected" : "module-chip"
              }
              disabled={busy || !ready}
              onClick={() => void load(item.id)}
            >
              {item.name}, {item.country}
              {defaultId === item.id ? (fa ? " · پیش‌فرض" : " · Default") : ""}
            </button>
          ))}
        </div>
        {selected !== defaultId && (
          <button
            className="secondary-button"
            type="button"
            disabled={busy || !ready}
            onClick={() => void makeDefault()}
          >
            {fa ? "این شهر پیش‌فرض باشد" : "Use this city by default"}
          </button>
        )}
        <div className="item-list">
          {locations
            .filter((item) => item.id !== "tehran")
            .map((item) => (
              <div className="list-row" key={item.id}>
                <span className="row-main">
                  <strong>{item.name}</strong>
                  <small>
                    {item.country} · {item.timezone}
                  </small>
                </span>
                <div className="module-actions">
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={busy || !ready}
                    onClick={() => void change(item, "up")}
                    aria-label={
                      fa ? `بردن ${item.name} به بالا` : `Move ${item.name} up`
                    }
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={busy || !ready}
                    onClick={() => void change(item, "down")}
                    aria-label={
                      fa
                        ? `بردن ${item.name} به پایین`
                        : `Move ${item.name} down`
                    }
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={busy || !ready}
                    onClick={() => void change(item, "delete")}
                    aria-label={fa ? `حذف ${item.name}` : `Remove ${item.name}`}
                  >
                    ×
                  </button>
                </div>
              </div>
            ))}
        </div>
        <label className="field-label" htmlFor="weather-city">
          {fa ? "جست‌وجوی شهر" : "Search city"}
        </label>
        <input
          id="weather-city"
          value={query}
          disabled={!ready || busy}
          onChange={(event) => {
            setQuery(event.target.value);
            setError("");
            if (event.target.value.trim().length < 2) setMatches([]);
          }}
          minLength={2}
          maxLength={80}
        />
        {searching && (
          <p role="status">{fa ? "در حال جست‌وجو…" : "Searching…"}</p>
        )}
        {matches.length > 0 && (
          <div className="item-list">
            {matches.map((item) => (
              <button
                className="list-row"
                type="button"
                key={`${item.name}-${item.latitude}-${item.longitude}`}
                disabled={busy || !ready}
                onClick={() => void add(item)}
              >
                {item.name}, {item.country} · {item.timezone}
              </button>
            ))}
          </div>
        )}
      </section>
      <section
        className="content-card glass-panel module-section"
        aria-busy={busy}
      >
        <h2>
          {fa ? "اکنون و پیش‌بینی" : "Current and forecast"} ·{" "}
          {snapshot.location.name}
        </h2>
        <p role="status">{statusText(snapshot.weather)}</p>
        {weather && (
          <>
            <p>
              <strong>{weather.current.temperature_2m ?? "—"} °C</strong> ·{" "}
              {fa ? "رطوبت" : "Humidity"}:
              {weather.current.relative_humidity_2m ?? "—"}% ·{" "}
              {fa ? "باد" : "Wind"}: {weather.current.wind_speed_10m ?? "—"}{" "}
              km/h
            </p>
            <h3>{fa ? "روزهای آینده" : "Next days"}</h3>
            <div className="item-list">
              {weather.daily.time.map((time, index) => (
                <div className="list-row" key={time}>
                  <span className="row-main">
                    <strong>
                      {date(time, {
                        weekday: "short",
                        month: "short",
                        day: "numeric",
                      })}
                    </strong>
                    <small>
                      {fa ? "احتمال بارش" : "Precipitation chance"}:{" "}
                      {weather.daily.precipitation_probability_max[index] ??
                        "—"}
                      %
                    </small>
                  </span>
                  <bdi>
                    {weather.daily.temperature_2m_min[index] ?? "—"} –{" "}
                    {weather.daily.temperature_2m_max[index] ?? "—"} °C
                  </bdi>
                </div>
              ))}
            </div>
            <h3>{fa ? "ساعت‌های آینده" : "Next hours"}</h3>
            <div className="item-list">
              {weather.hourly.time.slice(0, 24).map((time, index) => (
                <div className="list-row" key={time}>
                  <span>
                    {date(time, { weekday: "short", hour: "numeric" })}
                  </span>
                  <bdi>
                    {weather.hourly.temperature_2m[index] ?? "—"} °C ·{" "}
                    {weather.hourly.precipitation_probability[index] ?? "—"}%
                  </bdi>
                </div>
              ))}
            </div>
          </>
        )}
        {snapshot.weather.sourceTimestamp && (
          <small>
            {fa ? "زمان داده" : "Source time"}:{" "}
            {new Date(snapshot.weather.sourceTimestamp).toLocaleString(
              fa ? "fa-IR" : "en-US",
              { timeZone: snapshot.location.timezone },
            )}
          </small>
        )}
        {snapshot.weather.fetchedAt && (
          <small>
            {fa ? "دریافت‌شده" : "Fetched"}:{" "}
            {new Date(snapshot.weather.fetchedAt).toLocaleString(
              fa ? "fa-IR" : "en-US",
              { timeZone: snapshot.location.timezone },
            )}
          </small>
        )}
      </section>
      <section className="content-card glass-panel module-section">
        <h2>{fa ? "کیفیت هوا" : "Air quality"}</h2>
        <p role="status">{statusText(snapshot.air)}</p>
        {air && (
          <p>
            <bdi>US AQI: {air.current.us_aqi ?? "—"}</bdi> ·{" "}
            <bdi>PM₂.₅: {air.current.pm2_5 ?? "—"} µg/m³</bdi>
          </p>
        )}
        {snapshot.air.sourceTimestamp && (
          <small>
            {fa ? "زمان داده" : "Source time"}:{" "}
            {new Date(snapshot.air.sourceTimestamp).toLocaleString(
              fa ? "fa-IR" : "en-US",
              { timeZone: snapshot.location.timezone },
            )}
          </small>
        )}
        <p>
          {fa
            ? "کیفیت هوا خروجی مدل پیش‌بینی CAMS است، نه اندازه‌گیری ایستگاه محلی."
            : "Air quality is a CAMS model forecast, not a local station measurement."}
        </p>
      </section>
      <p>
        <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
          Open-Meteo
        </a>{" "}
        ·
        <a
          href="https://atmosphere.copernicus.eu/"
          target="_blank"
          rel="noreferrer"
        >
          CAMS
        </a>{" "}
        ·
        <a href="https://www.geonames.org/" target="_blank" rel="noreferrer">
          GeoNames
        </a>
      </p>
    </div>
  );
}
