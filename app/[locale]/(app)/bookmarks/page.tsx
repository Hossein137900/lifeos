import { requireUser } from "@/src/core/auth/session";
import { bookmarkCollection, bookmarkDto } from "@/src/modules/bookmarks/service";
import { BookmarkBoard } from "@/src/components/ui/BookmarkBoard";
import type { Locale } from "@/src/i18n/text";

export default async function BookmarksPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const user = await requireUser(locale);
  const items = await bookmarkCollection().find({ ownerId: user.id, deletedAt: { $exists: false } }).sort({ updatedAt: -1 }).limit(50).toArray();
  return <div className="narrow-page page-stack"><div className="page-heading" data-art="library"><h1>{locale === "fa" ? "لینک‌ها و مطالعهٔ بعدی" : "Links and read later"}</h1></div>
    <BookmarkBoard locale={locale} initial={items.map(bookmarkDto)}/></div>;
}
