import Link from "next/link";
import { notFound } from "next/navigation";
import { ObjectId } from "mongodb";
import { getDb } from "@/src/core/db/client";
import { requireUser } from "@/src/core/auth/session";
import { taskCollection, taskDto } from "@/src/modules/goals/repository";
import { projectCollection, projectDto } from "@/src/modules/projects/service";
import { listLinks } from "@/src/core/relations/service";
import { ProjectEditor } from "@/src/components/ui/ProjectEditor";
import { TaskBoard } from "@/src/components/ui/TaskBoard";
import { RelatedItems } from "@/src/components/ui/RelatedItems";
import type { Locale } from "@/src/i18n/text";

export default async function ProjectDetail({ params }: { params: Promise<{ locale: Locale; id: string }> }) {
  const { locale, id } = await params;
  const user = await requireUser(locale);
  if (!ObjectId.isValid(id)) notFound();
  const item = await projectCollection().findOne({ _id: new ObjectId(id), ownerId: user.id, deletedAt: { $exists: false } });
  if (!item) notFound();
  const [tasks, links] = await Promise.all([
    taskCollection(getDb()).find({ ownerId: user.id, projectId: item._id, deletedAt: { $exists: false } }).sort({ updatedAt: -1 }).limit(50).toArray(),
    listLinks(user.id, { type: "project", id }, locale),
  ]);
  return <div className="narrow-page page-stack"><div className="page-heading"><div><Link href={`/${locale}/projects`} className="module-back">{locale === "fa" ? "بازگشت به پروژه‌ها" : "Back to projects"}</Link><h1>{item.title}</h1></div></div>
    <ProjectEditor locale={locale} initial={projectDto(item)}/><TaskBoard locale={locale} initial={tasks.map(taskDto)} projectId={id}/>
    <RelatedItems locale={locale} source={{ type: "project", id }} initial={links || []}/></div>;
}
