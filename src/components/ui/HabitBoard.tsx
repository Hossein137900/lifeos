"use client";

import { toastFetch } from "@/src/components/ui/toast";

import { newOperationId } from "@/src/core/ids/operation-id";
import Link from "next/link";
import { useState } from "react";
import type { Locale } from "@/src/i18n/text";

type Habit = {
  id: string;
  title: string;
  targetCount: number;
  unit: string;
  activeWeekdays: number[];
  todayCount: number;
  todayVersion: number;
  todayScheduled: boolean;
  streak: number;
  today: string;
  version: number;
};
const days = [
  { id: 6, fa: "شنبه", en: "Sat" },
  { id: 0, fa: "یکشنبه", en: "Sun" },
  { id: 1, fa: "دوشنبه", en: "Mon" },
  { id: 2, fa: "سه‌شنبه", en: "Tue" },
  { id: 3, fa: "چهارشنبه", en: "Wed" },
  { id: 4, fa: "پنجشنبه", en: "Thu" },
  { id: 5, fa: "جمعه", en: "Fri" },
];

export function HabitBoard({
  locale,
  initial,
  today,
}: {
  locale: Locale;
  initial: Habit[];
  today: string;
}) {
  const fa = locale === "fa";
  const [items, setItems] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [weekdays, setWeekdays] = useState([0, 1, 2, 3, 4, 5, 6]);
  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      const response = await toastFetch("/api/habits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: data.get("title"),
          targetCount: Number(data.get("targetCount")),
          unit: data.get("unit"),
          activeWeekdays: weekdays,
          restDates: [],
          goalId: null,
          operationId: newOperationId(),
        }),
      });
      if (!response.ok) throw new Error();
      const created: Habit = await response.json();
      setItems((current) => [
        {
          ...created,
          todayCount: 0,
          todayVersion: 0,
          todayScheduled: true,
          streak: 0,
          today,
        },
        ...current,
      ]);
      form.reset();
    } catch {
      setError(
        fa
          ? "عادت ذخیره نشد. روزهای فعال را بررسی کنید."
          : "Could not save habit. Check active days.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function toggle(item: Habit) {
    setBusy(true);
    setError("");
    try {
      const response = await toastFetch(`/api/habits/${item.id}/entries`, {
        method: "PUT", 
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          occurrenceDate: today,
          count: item.todayCount >= item.targetCount ? 0 : item.targetCount,
          expectedVersion: item.todayVersion,
          operationId: newOperationId(),
        }),
      });
      if (!response.ok) throw new Error();
      const latest = await toastFetch(`/api/habits/${item.id}`);
      if (!latest.ok) throw new Error();
      const updated: Habit = await latest.json();
      setItems((current) =>
        current.map((value) => (value.id === item.id ? updated : value)),
      );
    } catch {
      setError(
        fa
          ? "ثبت انجام نشد. صفحه را تازه‌سازی کنید."
          : "Could not record. Refresh the page.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="content-card glass-panel module-section">
      <h2>{fa ? "عادت جدید" : "New habit"}</h2>
      <form className="module-form" onSubmit={create}>
        <label className="field-label" htmlFor="habit-title">
          {fa ? "نام عادت" : "Habit name"}
        </label>
        <input
          id="habit-title"
          name="title"
          required
          minLength={2}
          maxLength={120}
        />
        <div className="module-grid-two">
          <div>
            <label className="field-label" htmlFor="habit-target">
              {fa ? "هدف هر روز" : "Target per day"}
            </label>
            <input
              id="habit-target"
              name="targetCount"
              type="number"
              inputMode="numeric"
              min="1"
              max="1000"
              defaultValue="1"
              required
            />
          </div>
          <div>
            <label className="field-label" htmlFor="habit-unit">
              {fa ? "واحد" : "Unit"}
            </label>
            <input
              id="habit-unit"
              name="unit"
              defaultValue={fa ? "بار" : "times"}
              required
              maxLength={30}
            />
          </div>
        </div>
        <fieldset className="module-days">
          <legend>{fa ? "روزهای فعال" : "Active days"}</legend>
          {days.map((day) => (
            <label key={day.id}>
              <input
                type="checkbox"
                checked={weekdays.includes(day.id)}
                onChange={(event) =>
                  setWeekdays((current) =>
                    event.target.checked
                      ? [...current, day.id]
                      : current.filter((value) => value !== day.id),
                  )
                }
              />
              {fa ? day.fa : day.en}
            </label>
          ))}
        </fieldset>
        <button
          className="primary-button"
          disabled={busy || !weekdays.length}
          type="submit"
        >
          {fa ? "افزودن عادت" : "Add habit"}
        </button>
      </form>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <h2>{fa ? "عادت‌ها" : "Habits"}</h2>
      {items.length ? (
        <div className="item-list">
          {items.map((item) => (
            <div className="list-row" key={item.id}>
              <span className="row-main">
                <Link href={`/${locale}/habits/${item.id}`}>
                  <strong>{item.title}</strong>
                </Link>
                <small>
                  {item.todayCount} / {item.targetCount} {item.unit} ·{" "}
                  {fa ? "زنجیره" : "Streak"}: {item.streak}
                  {!item.todayScheduled
                    ? fa
                      ? " · روز غیرفعال"
                      : " · off day"
                    : ""}
                </small>
              </span>
              <button
                className="secondary-button"
                type="button"
                disabled={busy || !item.todayScheduled}
                onClick={() => void toggle(item)}
              >
                {item.todayCount >= item.targetCount
                  ? fa
                    ? "بازگشایی"
                    : "Undo"
                  : fa
                    ? "ثبت امروز"
                    : "Log today"}
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p className="empty-message">
          {fa ? "هنوز عادتی ندارید." : "No habits yet."}
        </p>
      )}
    </section>
  );
}
