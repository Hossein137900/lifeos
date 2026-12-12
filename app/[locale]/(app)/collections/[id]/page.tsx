import { notFound } from "next/navigation";
import { requireUser } from "@/src/core/auth/session";
import { getCollection, listRecords } from "@/src/modules/collections/service";
import { fileCollection, fileDto } from "@/src/modules/files/service";
import { CollectionDetail } from "@/src/components/ui/CollectionDetail";
import type { Locale } from "@/src/i18n/text";
export default async function CollectionPage({ params }: { params: Promise<{ locale: Locale; id: string }> }) {
  const { locale, id } = await params;
  const user = await requireUser(locale);
  const collection = await getCollection(user.id, id);
  if (!collection) notFound();
  const [records, files] = await Promise.all([listRecords(user.id, id), fileCollection().find({ ownerId: user.id,
    uploadStatus: "ready", deletedAt: { $exists: false } }).sort({ createdAt: -1 }).limit(50).toArray()]);
  return <div className="narrow-page page-stack"><div className="page-heading"><h1>{collection.name}</h1></div>
    <CollectionDetail locale={locale} initial={collection} initialRecords={records!} files={files.map(fileDto)} />
  </div>;
}
