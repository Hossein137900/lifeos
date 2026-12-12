"use client";

import { newOperationId } from "@/src/core/ids/operation-id";
import { useState } from "react";
import { Check } from "lucide-react";
import { text, type Locale } from "@/src/i18n/text";

type Task = { id: string; goalId: string | null; title: string; status: string; version: number };

export function TaskList({ locale, initial }: { locale: Locale; initial: Task[] }) {
  const [tasks, setTasks] = useState(initial);
  const [error, setError] = useState("");
  async function complete(task: Task) {
    setError("");
    const response = await fetch(`/api/tasks/${task.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "done", expectedVersion: task.version, operationId: newOperationId() }) });
    if (response.ok) setTasks((items) => items.filter((item) => item.id !== task.id));
    else setError(text[locale].authError);
  }
  return <section className="content-card glass-panel">{error && <p className="form-error" role="alert">{error}</p>}{tasks.length ? <div className="item-list">{tasks.map((task) => <div className="list-row" key={task.id}><button className="task-check" type="button" aria-label={`${text[locale].done}: ${task.title}`} onClick={() => void complete(task)}><Check size={18}/></button><span className="row-main"><strong>{task.title}</strong><small>{text[locale].goals}</small></span></div>)}</div> : <p className="empty-message">{text[locale].emptyTasks}</p>}</section>;
}
