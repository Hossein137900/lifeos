import { requireUser } from "@/src/core/auth/session";
import { noteCollection, noteDto } from "@/src/modules/notes/service";
import { NoteList } from "@/src/components/ui/NoteList";
import type { Locale } from "@/src/i18n/text";

export default async function NotesPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const user = await requireUser(locale);
  const items = await noteCollection().find({ ownerId: user.id, deletedAt: { $exists: false } }).sort({ updatedAt: -1 }).limit(50).toArray();
  return <div className="narrow-page page-stack"><div className="page-heading" data-art="library"><h1>{locale === "fa" ? "یادداشت‌ها و دفتر روزانه" : "Notes and journal"}</h1></div><NoteList locale={locale} initial={items.map(noteDto)}/></div>;
}
