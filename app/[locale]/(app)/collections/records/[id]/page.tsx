import { notFound } from "next/navigation";
import { requireUser } from "@/src/core/auth/session";
import { getCollection, getRecord } from "@/src/modules/collections/service";
import { fileCollection, fileDto } from "@/src/modules/files/service";
import { listLinks } from "@/src/core/relations/service";
import { RecordDetail } from "@/src/components/ui/RecordDetail";
import { RelatedItems } from "@/src/components/ui/RelatedItems";
import type { Locale } from "@/src/i18n/text";
export default async function RecordPage({ params }: { params: Promise<{ locale: Locale; id: string }> }) {
  const { locale, id } = await params;
  const user = await requireUser(locale);
  const record = await getRecord(user.id, id);
  if (!record) notFound();
  const [collection, files, links] = await Promise.all([getCollection(user.id, record.collectionId),
    fileCollection().find({ ownerId: user.id, uploadStatus: "ready", deletedAt: { $exists: false } })
      .sort({ createdAt: -1 }).limit(50).toArray(),
    listLinks(user.id, { type: "customRecord", id }, locale)]);
  if (!collection) notFound();
  return <div className="narrow-page page-stack"><div className="page-heading"><h1>{record.title}</h1></div>
    <RecordDetail locale={locale} collection={collection} initial={record} files={files.map(fileDto)} />
    <RelatedItems source={{ type: "customRecord", id }} locale={locale} initial={links ?? []} />
  </div>;
}
