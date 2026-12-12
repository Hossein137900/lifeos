import { requireUser } from "@/src/core/auth/session";
import { getDb } from "@/src/core/db/client";
import { taskCollection, taskDto } from "@/src/modules/goals/repository";
import { TaskBoard } from "@/src/components/ui/TaskBoard";
import { projectCollection, projectDto } from "@/src/modules/projects/service";
import type { Locale } from "@/src/i18n/text";

export default async function TasksPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const user = await requireUser(locale);
  const [tasks, projects] = await Promise.all([
    taskCollection(getDb()).find({ ownerId: user.id, deletedAt: { $exists: false }, archivedAt: { $exists: false } })
      .sort({ updatedAt: -1, _id: -1 }).limit(50).toArray(),
    projectCollection().find({ ownerId: user.id, deletedAt: { $exists: false } }).sort({ updatedAt: -1 }).limit(50).toArray(),
  ]);
  return <div className="narrow-page page-stack"><div className="page-heading" data-art="tasks"><h1>{locale === "fa" ? "کارها" : "Tasks"}</h1></div><TaskBoard locale={locale} initial={tasks.map(taskDto)} projects={projects.map(projectDto)}/></div>;
}
