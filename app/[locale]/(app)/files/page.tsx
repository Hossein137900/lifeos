import { requireUser } from "@/src/core/auth/session";
import { fileCollection, fileDto } from "@/src/modules/files/service";
import { FileBoard } from "@/src/components/ui/FileBoard";
import type { Locale } from "@/src/i18n/text";

export default async function FilesPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const user = await requireUser(locale);
  const items = await fileCollection().find({ ownerId: user.id, uploadStatus: "ready", deletedAt: { $exists: false } })
    .sort({ _id: -1 }).limit(30).toArray();
  return <div className="narrow-page page-stack"><div className="page-heading" data-art="library">
    <h1>{locale === "fa" ? "فایل‌های خصوصی" : "Private files"}</h1></div>
    <FileBoard locale={locale} initial={items.map(fileDto)} />
  </div>;
}
