"use client";

import { toastFetch } from "@/src/components/ui/toast";


import { GlassSelect } from "@/src/components/ui/GlassSelect";
import { GlassDateInput } from "@/src/components/ui/GlassTemporalInput";
import { newOperationId } from "@/src/core/ids/operation-id";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { Locale } from "@/src/i18n/text";
import { useHydrated } from "./useHydrated";

type Task = {
  id: string;
  title: string;
  status: "open" | "done";
  version: number;
  priority: "normal" | "high";
  dueDate: string | null;
  goalId: string | null;
  projectId: string | null;
};

export function TaskBoard({
  locale,
  initial,
  goalId,
  projectId,
  parentId,
  parentProjectId,
  projects = [],
}: {
  locale: Locale;
  initial: Task[];
  goalId?: string;
  projectId?: string;
  parentId?: string;
  parentProjectId?: string | null;
  projects?: { id: string; title: string }[];
}) {
  const fa = locale === "fa";
  const ready = useHydrated();
  const router = useRouter();
  const [tasks, setTasks] = useState(initial);
  const [filter, setFilter] = useState<"all" | "open" | "done">("all");
  const [dueFilter, setDueFilter] = useState<"all" | "today" | "upcoming" | "overdue">("all");
  const [selectedProject, setSelectedProject] = useState(projectId || "");
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [operationId, setOperationId] = useState(() => newOperationId());
  const fetchPage = useCallback(async (nextCursor?: string, signal?: AbortSignal) => {
    setLoading(true);
    try {
      const query = new URLSearchParams({ limit: "50", status: filter, due: dueFilter });
      if (projectId || selectedProject) query.set("projectId", projectId || selectedProject);
      if (parentId) query.set("parentId", parentId);
      if (goalId) query.set("goalId", goalId);
      if (nextCursor) query.set("cursor", nextCursor);
      const response = await toastFetch(`/api/tasks?${query}`, { cache: "no-store", signal });
      if (!response.ok) throw new Error("TASK_LOAD_FAILED");
      const data: { items: Task[]; nextCursor: string | null } = await response.json();
      setTasks((current) => nextCursor ? [...current, ...data.items] : data.items);
      setCursor(data.nextCursor);
      setError("");
    } catch {
      if (!signal?.aborted) setError(fa ? "فهرست کارها بارگذاری نشد. دوباره تلاش کنید." : "Could not load tasks. Try again.");
    } finally { if (!signal?.aborted) setLoading(false); }
  }, [fa, filter, dueFilter, goalId, parentId, projectId, selectedProject]);
  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => { if (!controller.signal.aborted) void fetchPage(undefined, controller.signal); });
    return () => controller.abort();
  }, [fetchPage]);
  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = event.currentTarget;
    const values = new FormData(form);
    try {
      const response = await toastFetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: values.get("title"),
          dueDate: values.get("dueDate") || null,
          priority: values.get("priority"),
          goalId: goalId ?? null,
          projectId: projectId || selectedProject || parentProjectId || null,
          parentId: parentId || null,
          recurrence: values.get("repeat") === "none" ? null : {
            calendar: values.get("calendar"), frequency: values.get("repeat"), interval: 1,
            weekdays: [], monthEndPolicy: "last-day", untilDate: null,
          },
          operationId,
        }),
      });
      if (!response.ok) throw new Error();
      const task: Task = await response.json();
      setTasks((list) => [task, ...list]);
      setOperationId(newOperationId());
      form.reset();
      await fetchPage();
    } catch {
      setError(
        fa
          ? "کار ذخیره نشد. دوباره تلاش کنید."
          : "Task could not be saved. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function toggle(task: Task) {
    setBusy(true);
    setError("");
    try {
      const response = await toastFetch(`/api/tasks/${task.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: task.status === "done" ? "open" : "done",
          expectedVersion: task.version,
          operationId: newOperationId(),
        }),
      });
      if (!response.ok) throw new Error();
      const updated: Task = await response.json();
      setTasks((list) =>
        list.map((item) => (item.id === task.id ? updated : item)),
      );
      await fetchPage();
      router.refresh();
    } catch {
      setError(
        fa
          ? "وضعیت کار تغییر نکرد. صفحه را تازه‌سازی کنید."
          : "Task did not update. Refresh the page.",
      );
    } finally {
      setBusy(false);
    }
  }
  const visible = tasks;
  return (
    <section className="content-card glass-panel module-section">
      <h2>{parentId ? fa ? "زیرکارها" : "Subtasks" : fa ? "کارها" : "Tasks"}</h2>
      <form className="module-form" onSubmit={create}>
        <label className="field-label" htmlFor="new-task-title">
          {parentId ? fa ? "عنوان زیرکار" : "Subtask title" : fa ? "عنوان کار" : "Task title"}
        </label>
        <input
          id="new-task-title"
          name="title"
          minLength={2}
          maxLength={120}
          required
          disabled={!ready || busy}
          placeholder={fa ? "یک قدم روشن بنویسید" : "Write a clear next step"}
        />
        <div className="module-grid-two">
          <div>
            <label className="field-label" htmlFor="new-task-date">
              {fa ? "موعد" : "Due date"}
            </label>
            <GlassDateInput id="new-task-date" name="dueDate" type="date" disabled={!ready || busy} />
          </div>
          <div>
            <label className="field-label" htmlFor="new-task-priority">
              {fa ? "اولویت" : "Priority"}
            </label>
            <GlassSelect id="new-task-priority" name="priority" disabled={!ready || busy}>
              <option value="normal">{fa ? "عادی" : "Normal"}</option>
              <option value="high">{fa ? "زیاد" : "High"}</option>
            </GlassSelect>
          </div>
        </div>
        <div className="module-grid-two"><div><label className="field-label" htmlFor="new-task-repeat">
          {fa ? "تکرار پس از تکمیل" : "Repeat after completion"}</label>
          <GlassSelect id="new-task-repeat" name="repeat" disabled={!ready || busy}><option value="none">{fa ? "بدون تکرار" : "No repeat"}</option>
            <option value="daily">{fa ? "روزانه" : "Daily"}</option>
            <option value="weekly">{fa ? "هفتگی" : "Weekly"}</option>
            <option value="monthly">{fa ? "ماهانه" : "Monthly"}</option>
            <option value="yearly">{fa ? "سالانه" : "Yearly"}</option></GlassSelect></div>
          <div><label className="field-label" htmlFor="new-task-calendar">{fa ? "تقویم تکرار" : "Repeat calendar"}</label>
            <GlassSelect id="new-task-calendar" name="calendar" disabled={!ready || busy}><option value="gregorian">{fa ? "میلادی" : "Gregorian"}</option>
              <option value="persian">{fa ? "شمسی" : "Persian"}</option></GlassSelect></div></div>
        <button className="primary-button" disabled={!ready || busy} type="submit">
          {busy
            ? fa
              ? "در حال ذخیره"
              : "Saving"
            : fa
              ? parentId ? "افزودن زیرکار" : "افزودن کار"
              : parentId ? "Add subtask" : "Add task"}
        </button>
      </form>
      <div
        className="module-actions"
        role="group"
        aria-label={fa ? "فیلتر کارها" : "Task filter"}
      >
        {(["all", "open", "done"] as const).map((value) => (
          <button
            key={value}
            type="button"
            disabled={!ready}
            className={
              filter === value ? "module-chip selected" : "module-chip"
            }
            onClick={() => setFilter(value)}
          >
            {value === "all"
              ? fa
                ? "همه"
                : "All"
              : value === "open"
                ? fa
                  ? "باز"
                  : "Open"
                : fa
                  ? "انجام‌شده"
                  : "Done"}
          </button>
        ))}
      </div>
      <div className="module-grid-two">
        <div><label className="field-label" htmlFor="task-due-filter">{fa ? "فیلتر موعد" : "Due filter"}</label>
          <GlassSelect id="task-due-filter" value={dueFilter} disabled={!ready} onChange={(event) => setDueFilter(event.target.value as typeof dueFilter)}>
            <option value="all">{fa ? "همه" : "All dates"}</option><option value="today">{fa ? "امروز" : "Today"}</option>
            <option value="upcoming">{fa ? "آینده" : "Upcoming"}</option><option value="overdue">{fa ? "عقب‌افتاده" : "Overdue"}</option>
          </GlassSelect></div>
        {!projectId && !parentId && <div><label className="field-label" htmlFor="task-project-filter">{fa ? "پروژه" : "Project"}</label>
          <GlassSelect id="task-project-filter" value={selectedProject} disabled={!ready} onChange={(event) => setSelectedProject(event.target.value)}>
            <option value="">{fa ? "همهٔ پروژه‌ها" : "All projects"}</option>
            {projects.map((project) => <option value={project.id} key={project.id}>{project.title}</option>)}
          </GlassSelect></div>}
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {visible.length ? (
        <div className="item-list">
          {visible.map((task) => (
            <div className="list-row" key={task.id}>
              <button
                className="task-check"
                type="button"
                disabled={!ready || busy}
                aria-label={`${task.status === "done" ? (fa ? "بازگشایی" : "Reopen") : fa ? "تکمیل" : "Complete"}: ${task.title}`}
                onClick={() => void toggle(task)}
              >
                {task.status === "done" ? "✓" : "○"}
              </button>
              <span className="row-main">
                <Link href={`/${locale}/tasks/${task.id}`}>
                  <strong>{task.title}</strong>
                </Link>
                <small>
                  {task.dueDate ||
                    (task.priority === "high"
                      ? fa
                        ? "اولویت زیاد"
                        : "High priority"
                      : "")}
                </small>
              </span>
            </div>
          ))}
        </div>
      ) : (
        <p className="empty-message">
          {loading ? (fa ? "در حال بارگذاری…" : "Loading…") : fa ? "کاری در این فیلتر نیست." : "No tasks in this view."}
        </p>
      )}
      {cursor && <button className="secondary-button" type="button" disabled={!ready || loading} onClick={() => void fetchPage(cursor)}>
        {loading ? (fa ? "در حال بارگذاری…" : "Loading…") : fa ? "نمایش کارهای بیشتر" : "Load more tasks"}
      </button>}
    </section>
  );
}
