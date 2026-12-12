"use client";

import { toastFetch } from "@/src/components/ui/toast";



import { GlassDateTimeInput } from "@/src/components/ui/GlassDateTimeInput";
import { GlassTimeInput } from "@/src/components/ui/GlassTemporalInput";
import { newOperationId } from "@/src/core/ids/operation-id";
import Link from "next/link";
import { useState } from "react";
import type { Locale } from "@/src/i18n/text";
import { PushSetup } from "./PushSetup";
import { useHydrated } from "./useHydrated";

type Notification = {
  id: string;
  title: string;
  message: string;
  kind: string;
  source: { type: string; id: string } | null;
  readAt: string | null;
  snoozedUntil: string | null;
  createdAt: string;
  version: number;
};
type Reminder = {
  id: string;
  title: string;
  message: string;
  dueAt: string;
  status: string;
  source: { type: string; id: string } | null;
  version: number;
};
type Preferences = {
  quietStart: string | null;
  quietEnd: string | null;
  hideSensitive: boolean;
  inAppEnabled: boolean;
  pushEnabled: boolean;
  channels: { reminders: boolean; goals: boolean; finance: boolean; market: boolean; automation: boolean };
};
const routes: Record<string, string> = {
  goal: "goals",
  task: "tasks",
  project: "projects",
  note: "notes",
  bookmark: "bookmarks",
  file: "files",
  book: "library",
  audioTrack: "audio",
  transaction: "finance",
};
function detailHref(locale: Locale, ref: Notification["source"]) {
  return ref && routes[ref.type]
    ? `/${locale}/${routes[ref.type]}${["audioTrack", "transaction"].includes(ref.type) ? "" : `/${ref.id}`}`
    : null;
}
function tenMinutesFromNow() {
  return new Date(Date.now() + 10 * 60000).toISOString();
}

export function NotificationCenter({
  locale,
  ownerId,
  initialNotifications,
  initialReminders,
  initialPreferences,
}: {
  locale: Locale;
  ownerId: string;
  initialNotifications: Notification[];
  initialReminders: Reminder[];
  initialPreferences: Preferences;
}) {
  const fa = locale === "fa";
  const ready = useHydrated();
  const [items, setItems] = useState(initialNotifications);
  const [reminders, setReminders] = useState(initialReminders);
  const [preferences, setPreferences] = useState(initialPreferences);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [cursor, setCursor] = useState<string | null>(null);
  const fmt = (date: string) =>
    new Intl.DateTimeFormat(fa ? "fa-IR" : "en-US", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(date));

  async function action(
    item: Notification,
    kind: "read" | "unread" | "snooze",
  ) {
    setBusy(true);
    setError("");
    try {
      const response = await toastFetch(`/api/notifications/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: kind,
          expectedVersion: item.version,
          operationId: newOperationId(),
          ...(kind === "snooze" ? { snoozedUntil: tenMinutesFromNow() } : {}),
        }),
      });
      if (!response.ok) throw new Error();
      const updated: Notification = await response.json();
      setItems((current) =>
        current.map((value) => (value.id === item.id ? updated : value)),
      );
      if (kind === "snooze")
        setNotice(
          fa
            ? "یادآور برای ۱۰ دقیقهٔ دیگر تنظیم شد."
            : "Reminder snoozed for 10 minutes.",
        );
    } catch {
      setError(
        fa
          ? "تغییر اعلان ذخیره نشد. صفحه را تازه‌سازی کنید."
          : "Could not update notification. Refresh the page.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    const form = event.currentTarget;
    const data = new FormData(form);
    const due = new Date(String(data.get("dueAt")));
    if (Number.isNaN(due.getTime())) {
      setError(fa ? "زمان نامعتبر است." : "Invalid time.");
      setBusy(false);
      return;
    }
    try {
      const response = await toastFetch("/api/reminders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: data.get("title"),
          message: data.get("message"),
          dueAt: due.toISOString(),
          source: null,
          operationId: newOperationId(),
        }),
      });
      if (!response.ok) throw new Error();
      const item: Reminder = await response.json();
      setReminders((current) => [item, ...current]);
      form.reset();
      setNotice(fa ? "یادآور ثبت شد." : "Reminder saved.");
    } catch {
      setError(
        fa
          ? "یادآور ذخیره نشد؛ زمان را بررسی کنید."
          : "Could not save reminder. Check the time.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function cancel(item: Reminder) {
    setBusy(true);
    setError("");
    try {
      const response = await toastFetch(`/api/reminders/${item.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedVersion: item.version,
          operationId: newOperationId(),
        }),
      });
      if (!response.ok) throw new Error();
      setReminders((current) =>
        current.filter((value) => value.id !== item.id),
      );
    } catch {
      setError(fa ? "لغو یادآور انجام نشد." : "Could not cancel reminder.");
    } finally {
      setBusy(false);
    }
  }
  async function savePreferences(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const data = new FormData(event.currentTarget);
    try {
      const response = await toastFetch("/api/notifications/preferences", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          quietStart: data.get("quietStart") || null,
          quietEnd: data.get("quietEnd") || null,
          hideSensitive: data.has("hideSensitive"),
          inAppEnabled: true,
          pushEnabled: data.has("pushEnabled"),
          channels: { reminders: data.has("channel-reminders"), goals: data.has("channel-goals"),
            finance: data.has("channel-finance"), market: data.has("channel-market"),
            automation: data.has("channel-automation") },
        }),
      });
      if (!response.ok) throw new Error();
      setPreferences(await response.json());
      setNotice(fa ? "تنظیمات ذخیره شد." : "Preferences saved.");
    } catch {
      setError(fa ? "تنظیمات ذخیره نشد." : "Could not save preferences.");
    } finally {
      setBusy(false);
    }
  }
  async function loadMore() {
    setBusy(true);
    setError("");
    try {
      const response = await toastFetch(
        `/api/notifications${cursor ? `?cursor=${cursor}` : ""}`,
      );
      if (!response.ok) throw new Error();
      const data: { items: Notification[]; nextCursor: string | null } =
        await response.json();
      setItems((current) => [
        ...current,
        ...data.items.filter(
          (item) => !current.some((old) => old.id === item.id),
        ),
      ]);
      setCursor(data.nextCursor);
    } catch {
      setError(
        fa ? "بارگذاری اعلان‌ها انجام نشد." : "Could not load notifications.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="page-stack">
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      <section className="content-card glass-panel module-section">
        <h2>{fa ? "یادآور جدید" : "New reminder"}</h2>
        <form className="module-form" onSubmit={create}>
          <label className="field-label" htmlFor="reminder-title">
            {fa ? "عنوان" : "Title"}
          </label>
          <input
            id="reminder-title"
            name="title"
            disabled={!ready || busy}
            minLength={2}
            maxLength={200}
            required
          />
          <label className="field-label" htmlFor="reminder-message">
            {fa ? "توضیح" : "Message"}
          </label>
          <input id="reminder-message" name="message" maxLength={2000} disabled={!ready || busy} />
          <label className="field-label" htmlFor="reminder-due">
            {fa ? "زمان محلی" : "Local time"}
          </label>
          <GlassDateTimeInput
            id="reminder-due"
            name="dueAt"
            type="datetime-local"
            required
            disabled={!ready || busy}
          />
          <button className="primary-button" disabled={!ready || busy} type="submit">
            {fa ? "ثبت یادآور" : "Save reminder"}
          </button>
        </form>
        <h3>{fa ? "یادآورهای پیش‌رو" : "Upcoming reminders"}</h3>
        {reminders.length ? (
          <div className="item-list">
            {reminders.map((item) => (
              <div className="list-row" key={item.id}>
                <span className="row-main">
                  <strong>{item.title}</strong>
                  <small>{fmt(item.dueAt)}</small>
                </span>
                <button
                  className="secondary-button"
                  type="button"
                  disabled={!ready || busy}
                  onClick={() => void cancel(item)}
                >
                  {fa ? "لغو" : "Cancel"}
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="empty-message">
            {fa ? "یادآور فعالی ندارید." : "No upcoming reminders."}
          </p>
        )}
      </section>
      <section className="content-card glass-panel module-section">
        <h2>{fa ? "مرکز اعلان" : "Notification center"}</h2>
        {items.length ? (
          <div className="item-list">
            {items.map((item) => {
              const href = detailHref(locale, item.source);
              return (
                <div className="list-row" key={item.id}>
                  <span className="row-main">
                    {href ? (
                      <Link href={href}>
                        <strong>{item.title}</strong>
                      </Link>
                    ) : (
                      <strong>{item.title}</strong>
                    )}
                    <small>
                      {item.message} · {fmt(item.createdAt)}
                    </small>
                  </span>
                  <div className="module-actions">
                    <button
                      className="secondary-button"
                      type="button"
                      disabled={!ready || busy}
                      onClick={() =>
                        void action(item, item.readAt ? "unread" : "read")
                      }
                    >
                      {item.readAt
                        ? fa
                          ? "نخوانده"
                          : "Unread"
                        : fa
                          ? "خوانده شد"
                          : "Mark read"}
                    </button>
                    {item.kind === "reminder" && (
                      <button
                        className="secondary-button"
                        type="button"
                        disabled={!ready || busy}
                        onClick={() => void action(item, "snooze")}
                      >
                        {fa ? "۱۰ دقیقه بعد" : "Snooze 10 min"}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="empty-message">
            {fa ? "اعلانی ندارید." : "No notifications yet."}
          </p>
        )}
        <button
          className="secondary-button"
          type="button"
          disabled={!ready || busy}
          onClick={() => void loadMore()}
        >
          {fa ? "بارگذاری اعلان‌های بیشتر" : "Load more notifications"}
        </button>
      </section>
      <section className="content-card glass-panel module-section">
        <h2>{fa ? "تنظیمات اعلان" : "Notification preferences"}</h2>
        <p>
          {fa
            ? "اعلان‌های داخل برنامه همیشه در این صفحه در دسترس‌اند. زمان سکوت فقط ارسال Push را عقب می‌اندازد."
            : "In-app notifications remain here. Quiet hours delay browser push delivery."}
        </p>
        <form className="module-form" onSubmit={savePreferences}>
          <div className="module-grid-two">
            <div>
              <label className="field-label" htmlFor="quiet-start">
                {fa ? "شروع سکوت" : "Quiet start"}
              </label>
              <GlassTimeInput
                id="quiet-start"
                name="quietStart"
                type="time"
                defaultValue={preferences.quietStart ?? ""}
                disabled={!ready || busy}
              />
            </div>
            <div>
              <label className="field-label" htmlFor="quiet-end">
                {fa ? "پایان سکوت" : "Quiet end"}
              </label>
              <GlassTimeInput
                id="quiet-end"
                name="quietEnd"
                type="time"
                defaultValue={preferences.quietEnd ?? ""}
                disabled={!ready || busy}
              />
            </div>
          </div>
          <label>
            <input
              type="checkbox"
              name="hideSensitive"
              defaultChecked={preferences.hideSensitive}
              disabled={!ready || busy}
            />
            {fa
              ? "مخفی‌کردن متن حساس در اعلان‌های بیرونی"
              : "Hide sensitive content in external notifications"}
          </label>
          <label>
            <input type="checkbox" name="pushEnabled" checked={preferences.pushEnabled} disabled={!ready || busy}
              onChange={(event) => setPreferences((current) => ({ ...current, pushEnabled: event.target.checked }))} />
            {fa ? "ارسال Push به دستگاه‌های عضو" : "Send push to subscribed devices"}
          </label>
          <fieldset className="module-section"><legend>{fa ? "دسته‌های Push" : "Push categories"}</legend>
            <div className="module-actions">
            {(["reminders", "goals", "finance", "market", "automation"] as const).map((category) =>
              <label className="quality-check" key={category}>
                <input type="checkbox" name={`channel-${category}`} checked={preferences.channels[category]} disabled={!ready || busy}
                  onChange={(event) => setPreferences((current) => ({ ...current, channels: {
                    ...current.channels, [category]: event.target.checked } }))} />
                {fa ? ({ reminders: "یادآورها", goals: "هدف‌ها", finance: "مالی", market: "بازار",
                  automation: "اتوماسیون" })[category] : category}
              </label>)}
            </div>
          </fieldset>
          <button className="primary-button" type="submit" disabled={!ready || busy}>
            {fa ? "ذخیرهٔ تنظیمات" : "Save preferences"}
          </button>
        </form>
        <PushSetup locale={locale} ownerId={ownerId} preferences={preferences} onPreferences={setPreferences} />
      </section>
    </div>
  );
}
