import { requireUser } from "@/src/core/auth/session";
import { listBooks } from "@/src/modules/library/service";
import { fileCollection, fileDto } from "@/src/modules/files/service";
import { LibraryBoard } from "@/src/components/ui/LibraryBoard";
import { getDb } from "@/src/core/db/client";
import { goalCollection, goalDto } from "@/src/modules/goals/repository";
import type { Locale } from "@/src/i18n/text";

export default async function LibraryPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const user = await requireUser(locale);
  const [books, files, goals] = await Promise.all([listBooks(user.id), fileCollection().find({ ownerId: user.id,
    mime: "application/pdf", uploadStatus: "ready", deletedAt: { $exists: false } })
    .sort({ createdAt: -1 }).limit(50).toArray(),
  goalCollection(getDb()).find({ ownerId: user.id, deletedAt: { $exists: false } })
    .sort({ updatedAt: -1 }).toArray()]);
  return <div className="narrow-page page-stack"><div className="page-heading" data-art="library">
    <h1>{locale === "fa" ? "کتابخانهٔ PDF" : "PDF library"}</h1></div>
    <LibraryBoard locale={locale} initialBooks={books} initialFiles={files.map(fileDto)}
      goals={goals.map(goalDto)} />
  </div>;
}
