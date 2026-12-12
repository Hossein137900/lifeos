import { getDb } from "@/src/core/db/client";
import { requireUser } from "@/src/core/auth/session";
import { projectDto } from "@/src/modules/projects/service";
import { ProjectBoard } from "@/src/components/ui/ProjectBoard";
import type { Locale } from "@/src/i18n/text";

export default async function ProjectsPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const user = await requireUser(locale);
  const items = await getDb().collection<import("@/src/modules/projects/service").ProjectDocument>("projects")
    .find({ ownerId: user.id, deletedAt: { $exists: false } }).sort({ updatedAt: -1 }).limit(50).toArray();
  return <div className="narrow-page page-stack"><div className="page-heading" data-art="goals"><h1>{locale === "fa" ? "پروژه‌ها" : "Projects"}</h1></div><ProjectBoard locale={locale} initial={items.map(projectDto)}/></div>;
}
