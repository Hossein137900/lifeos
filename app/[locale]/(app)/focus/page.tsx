import { getDb } from "@/src/core/db/client";
import { requireUser } from "@/src/core/auth/session";
import { focusCollection, focusDto } from "@/src/modules/focus/service";
import { taskCollection, taskDto } from "@/src/modules/goals/repository";
import { FocusPlayer } from "@/src/components/ui/FocusPlayer";
import type { Locale } from "@/src/i18n/text";

export default async function FocusPage({ params, searchParams }: { params: Promise<{ locale: Locale }>;
  searchParams: Promise<{ taskId?: string }> }) {
  const { locale } = await params;
  const { taskId } = await searchParams;
  const user = await requireUser(locale);
  const [active, history, tasks, projects, books] = await Promise.all([
    focusCollection().findOne({ ownerId: user.id, active: true }),
    focusCollection().find({ ownerId: user.id, active: false }).sort({ startedAt: -1 }).limit(50).toArray(),
    taskCollection(getDb()).find({ ownerId: user.id, deletedAt: { $exists: false } }).sort({ updatedAt: -1 }).limit(50).toArray(),
    getDb().collection<{ title: string }>("projects").find({ ownerId: user.id, deletedAt: { $exists: false } })
      .sort({ updatedAt: -1 }).limit(50).toArray(),
    getDb().collection<{ title: string }>("books").find({ ownerId: user.id, deletedAt: { $exists: false } })
      .sort({ updatedAt: -1 }).limit(50).toArray(),
  ]);
  const taskDtos = tasks.map(taskDto);
  return <div className="narrow-page page-stack"><div className="page-heading" data-art="goals"><h1>{locale === "fa" ? "تمرکز" : "Focus"}</h1></div>
    <FocusPlayer locale={locale} initialActive={active ? focusDto(active) : null} initialHistory={history.map((item) => focusDto(item))}
      tasks={taskDtos} projects={projects.map((item) => ({ id: item._id.toHexString(), title: item.title }))}
      books={books.map((item) => ({ id: item._id.toHexString(), title: item.title }))}
      selectedTaskId={taskDtos.some((item) => item.id === taskId) ? taskId! : null}/></div>;
}
