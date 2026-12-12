"use client";

import { toastFetch } from "@/src/components/ui/toast";


import { GlassSelect } from "@/src/components/ui/GlassSelect";
import { newOperationId } from "@/src/core/ids/operation-id";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { Locale } from "@/src/i18n/text";

type Session = {
  id: string;
  kind: "focus" | "break";
  taskId: string | null;
  projectId: string | null;
  bookId: string | null;
  targetMinutes: number | null;
  startedAt: string;
  pausedAt: string | null;
  endedAt: string | null;
  elapsedMs: number;
  active: boolean;
  version: number;
};
type Task = { id: string; title: string };
function display(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return `${String(Math.floor(seconds / 3600)).padStart(2, "0")}:${String(Math.floor((seconds % 3600) / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

export function FocusPlayer({
  locale,
  initialActive,
  initialHistory,
  tasks,
  projects,
  books,
  selectedTaskId,
}: {
  locale: Locale;
  initialActive: Session | null;
  initialHistory: Session[];
  tasks: Task[];
  projects: Task[];
  books: Task[];
  selectedTaskId: string | null;
}) {
  const fa = locale === "fa";
  const [active, setActive] = useState(initialActive);
  const [history, setHistory] = useState(initialHistory);
  const [receivedAt, setReceivedAt] = useState(() => Date.now());
  const [clock, setClock] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sessionKind, setSessionKind] = useState<"focus" | "break">("focus");
  useEffect(() => {
    if (!active || active.pausedAt) return;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  async function start(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const data = new FormData(event.currentTarget);
    try {
      const response = await toastFetch("/api/focus", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: data.get("kind"),
          taskId: data.get("taskId") || null,
          projectId: data.get("projectId") || null,
          bookId: data.get("bookId") || null,
          targetMinutes: Number(data.get("targetMinutes")),
          operationId: newOperationId(),
        }),
      });
      if (!response.ok) throw new Error();
      setActive(await response.json());
      setReceivedAt(Date.now());
      setClock(Date.now());
    } catch {
      setError(
        fa
          ? "جلسه شروع نشد. اگر جلسهٔ دیگری باز است صفحه را تازه‌سازی کنید."
          : "Could not start. Refresh if another session is open.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function action(value: "pause" | "resume" | "end") {
    if (!active) return;
    setBusy(true);
    setError("");
    try {
      const response = await toastFetch(`/api/focus/${active.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: value,
          expectedVersion: active.version,
          operationId: newOperationId(),
        }),
      });
      if (!response.ok) throw new Error();
      const updated: Session = await response.json();
      setReceivedAt(Date.now());
      setClock(Date.now());
      if (value === "end") {
        setHistory((items) => [updated, ...items]);
        setActive(null);
      } else setActive(updated);
    } catch {
      setError(
        fa
          ? "تغییر وضعیت انجام نشد. صفحه را تازه‌سازی کنید."
          : "Action failed. Refresh the page.",
      );
    } finally {
      setBusy(false);
    }
  }
  const elapsed = active
    ? active.elapsedMs + (active.pausedAt ? 0 : Math.max(0, clock - receivedAt))
    : 0;
  return (
    <section className="content-card glass-panel module-section">
      <h2>{fa ? "تمرکز و زمان" : "Focus and time"}</h2>
      {active ? (
        <div className="module-section">
          <div
            className="module-metric"
            role="timer"
            aria-label={fa ? "زمان سپری‌شده" : "Elapsed time"}
          >
            {display(elapsed)}
          </div>
          {active.targetMinutes && <p role="status">{fa ? "باقی‌مانده" : "Remaining"}: {display(Math.max(0,
            active.targetMinutes * 60000 - elapsed))}</p>}
          <p>
            {active.kind === "break"
              ? fa
                ? "استراحت"
                : "Break"
              : fa
                ? "تمرکز"
                : "Focus"}
            {active.taskId
              ? ` · ${tasks.find((task) => task.id === active.taskId)?.title || ""}`
              : ""}
            {active.projectId ? ` · ${projects.find((project) => project.id === active.projectId)?.title || ""}` : ""}
            {active.bookId ? ` · ${books.find((book) => book.id === active.bookId)?.title || ""}` : ""}
          </p>
          <div className="module-actions">
            <button
              className="primary-button"
              type="button"
              disabled={busy}
              onClick={() => void action(active.pausedAt ? "resume" : "pause")}
            >
              {active.pausedAt
                ? fa
                  ? "ادامه"
                  : "Resume"
                : fa
                  ? "مکث"
                  : "Pause"}
            </button>
            <button
              className="secondary-button"
              type="button"
              disabled={busy}
              onClick={() => void action("end")}
            >
              {fa ? "پایان جلسه" : "End session"}
            </button>
          </div>
        </div>
      ) : (
        <form className="module-form" onSubmit={start}>
          <label className="field-label" htmlFor="focus-kind">
            {fa ? "نوع جلسه" : "Session type"}
          </label>
          <GlassSelect id="focus-kind" name="kind" value={sessionKind}
            onChange={(event) => setSessionKind(event.target.value as "focus" | "break")}>
            <option value="focus">{fa ? "تمرکز" : "Focus"}</option>
            <option value="break">{fa ? "استراحت" : "Break"}</option>
          </GlassSelect>
          <label className="field-label" htmlFor="focus-target">{fa ? "مدت هدف (دقیقه)" : "Target minutes"}</label>
          <input id="focus-target" name="targetMinutes" type="number" inputMode="numeric" min={1} max={240} required
            key={sessionKind} defaultValue={sessionKind === "break" ? 5 : 25} />
          <label className="field-label" htmlFor="focus-task">
            {fa ? "کار مرتبط" : "Linked task"}
          </label>
          <GlassSelect
            id="focus-task"
            name="taskId"
            defaultValue={selectedTaskId || ""}
          >
            <option value="">{fa ? "بدون کار" : "No task"}</option>
            {tasks.map((task) => (
              <option value={task.id} key={task.id}>
                {task.title}
              </option>
            ))}
          </GlassSelect>
          <label className="field-label" htmlFor="focus-project">{fa ? "پروژهٔ مرتبط" : "Linked project"}</label>
          <GlassSelect id="focus-project" name="projectId"><option value="">{fa ? "بدون پروژه" : "No project"}</option>
            {projects.map((project) => <option value={project.id} key={project.id}>{project.title}</option>)}</GlassSelect>
          <label className="field-label" htmlFor="focus-book">{fa ? "کتاب مرتبط" : "Linked book"}</label>
          <GlassSelect id="focus-book" name="bookId"><option value="">{fa ? "بدون کتاب" : "No book"}</option>
            {books.map((book) => <option value={book.id} key={book.id}>{book.title}</option>)}</GlassSelect>
          <button className="primary-button" type="submit" disabled={busy}>
            {fa ? "شروع" : "Start"}
          </button>
        </form>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <h2>{fa ? "جلسه‌های اخیر" : "Recent sessions"}</h2>
      {history.length ? (
        <div className="item-list">
          {history.map((item) => (
            <div className="list-row" key={item.id}>
              <span className="row-main">
                <strong>{display(item.elapsedMs)}</strong>
                <small>
                  {new Date(item.startedAt).toLocaleString(
                    fa ? "fa-IR" : "en-US",
                  )}{" "}
                  · {item.kind}
                </small>
              </span>
              {item.taskId && (
                <Link
                  href={`/${locale}/tasks/${item.taskId}`}
                  className="secondary-button"
                >
                  {fa ? "کار" : "Task"}
                </Link>
              )}
              {item.projectId && <Link href={`/${locale}/projects/${item.projectId}`} className="secondary-button">
                {fa ? "پروژه" : "Project"}</Link>}
              {item.bookId && <Link href={`/${locale}/library/${item.bookId}`} className="secondary-button">
                {fa ? "کتاب" : "Book"}</Link>}
            </div>
          ))}
        </div>
      ) : (
        <p className="empty-message">
          {fa ? "هنوز جلسه‌ای ثبت نشده است." : "No sessions yet."}
        </p>
      )}
    </section>
  );
}
