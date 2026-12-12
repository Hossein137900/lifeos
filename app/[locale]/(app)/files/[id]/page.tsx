import { ObjectId } from "mongodb";
import { notFound } from "next/navigation";
import { requireUser } from "@/src/core/auth/session";
import { fileCollection, fileDto } from "@/src/modules/files/service";
import { listLinks } from "@/src/core/relations/service";
import { FileDetail } from "@/src/components/ui/FileDetail";
import type { Locale } from "@/src/i18n/text";

export default async function FilePage({ params }: { params: Promise<{ locale: Locale; id: string }> }) {
  const { locale, id } = await params;
  const user = await requireUser(locale);
  if (!ObjectId.isValid(id)) notFound();
  const item = await fileCollection().findOne({ _id: new ObjectId(id), ownerId: user.id,
    uploadStatus: "ready", deletedAt: { $exists: false } });
  if (!item) notFound();
  const links = await listLinks(user.id, { type: "file", id }, locale) ?? [];
  return <div className="narrow-page page-stack"><div className="page-heading"><h1>{item.filename}</h1></div>
    <FileDetail locale={locale} initial={fileDto(item)} links={links} />
  </div>;
}
