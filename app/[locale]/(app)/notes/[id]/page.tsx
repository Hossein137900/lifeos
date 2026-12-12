import Link from "next/link";
import { notFound } from "next/navigation";
import { ObjectId } from "mongodb";
import { requireUser } from "@/src/core/auth/session";
import { noteCollection, noteDto } from "@/src/modules/notes/service";
import { listLinks } from "@/src/core/relations/service";
import { NoteEditor } from "@/src/components/ui/NoteEditor";
import { RelatedItems } from "@/src/components/ui/RelatedItems";
import type { Locale } from "@/src/i18n/text";

export default async function NoteDetail({ params }: { params: Promise<{ locale: Locale; id: string }> }) {
  const { locale, id } = await params;
  const user = await requireUser(locale);
  if (!ObjectId.isValid(id)) notFound();
  const note = await noteCollection().findOne({ _id: new ObjectId(id), ownerId: user.id, deletedAt: { $exists: false } });
  if (!note) notFound();
  const links = await listLinks(user.id, { type: "note", id }, locale);
  return <div className="narrow-page page-stack"><div className="page-heading"><div><Link href={`/${locale}/notes`} className="module-back">{locale === "fa" ? "بازگشت به یادداشت‌ها" : "Back to notes"}</Link><h1>{note.title}</h1></div></div>
    <NoteEditor key={id} locale={locale} initial={noteDto(note)} ownerId={user.id}/><RelatedItems locale={locale} source={{ type: "note", id }} initial={links || []}/></div>;
}
