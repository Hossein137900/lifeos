import Link from "next/link";
import { notFound } from "next/navigation";
import { ObjectId } from "mongodb";
import { getDb } from "@/src/core/db/client";
import { requireUser } from "@/src/core/auth/session";
import { taskCollection, taskDto, goalCollection, goalDto } from "@/src/modules/goals/repository";
import { listLinks } from "@/src/core/relations/service";
import { TaskEditor } from "@/src/components/ui/TaskEditor";
import { TaskBoard } from "@/src/components/ui/TaskBoard";
import { projectCollection, projectDto } from "@/src/modules/projects/service";
import { RelatedItems } from "@/src/components/ui/RelatedItems";
import { taskRecurrenceFor } from "@/src/modules/tasks/service";
import type { Locale } from "@/src/i18n/text";

export default async function TaskDetail({ params }: { params: Promise<{ locale: Locale; id: string }> }) {
  const { locale, id } = await params;
  const user = await requireUser(locale);
  if (!ObjectId.isValid(id)) notFound();
  const task = await taskCollection(getDb()).findOne({ _id: new ObjectId(id), ownerId: user.id, deletedAt: { $exists: false } });
  if (!task) notFound();
  const [goals, projects, links, recurrence, children] = await Promise.all([
    goalCollection(getDb()).find({ ownerId: user.id, deletedAt: { $exists: false } }).sort({ updatedAt: -1 }).limit(50).toArray(),
    projectCollection().find({ ownerId: user.id, deletedAt: { $exists: false } }).sort({ updatedAt: -1 }).limit(50).toArray(),
    listLinks(user.id, { type: "task", id }, locale),
    taskRecurrenceFor(user.id, task.recurrenceId?.toHexString() ?? null),
    taskCollection(getDb()).find({ ownerId: user.id, parentId: task._id,
      deletedAt: { $exists: false }, archivedAt: { $exists: false } })
      .sort({ updatedAt: -1, _id: -1 }).limit(50).toArray(),
  ]);
  return <div className="narrow-page page-stack"><div className="page-heading"><div><Link href={`/${locale}/tasks`} className="module-back">{locale === "fa" ? "بازگشت به کارها" : "Back to tasks"}</Link><h1>{task.title}</h1></div></div>
    <Link className="secondary-button" href={`/${locale}/focus?taskId=${id}`}>{locale === "fa" ? "شروع تمرکز روی این کار" : "Focus on this task"}</Link>
    <TaskEditor locale={locale} initial={taskDto(task)} goals={goals.map(goalDto)}
      projects={projects.map(projectDto)} initialRecurrence={recurrence}/>
    <TaskBoard locale={locale} initial={children.map(taskDto)} parentId={id}
      parentProjectId={task.projectId?.toHexString() ?? null}/>
    <RelatedItems locale={locale} source={{ type: "task", id }} initial={links || []}/>
  </div>;
}
