import Link from "next/link";
import { notFound } from "next/navigation";
import { ObjectId } from "mongodb";
import { requireUser } from "@/src/core/auth/session";
import { bookmarkCollection, bookmarkDto } from "@/src/modules/bookmarks/service";
import { listLinks } from "@/src/core/relations/service";
import { BookmarkEditor } from "@/src/components/ui/BookmarkEditor";
import { RelatedItems } from "@/src/components/ui/RelatedItems";
import type { Locale } from "@/src/i18n/text";

export default async function BookmarkDetail({ params }: { params: Promise<{ locale: Locale; id: string }> }) {
  const { locale, id } = await params;
  const user = await requireUser(locale);
  if (!ObjectId.isValid(id)) notFound();
  const item = await bookmarkCollection().findOne({ _id: new ObjectId(id), ownerId: user.id, deletedAt: { $exists: false } });
  if (!item) notFound();
  const links = await listLinks(user.id, { type: "bookmark", id }, locale);
  return <div className="narrow-page page-stack"><div className="page-heading"><div><Link href={`/${locale}/bookmarks`} className="module-back">{locale === "fa" ? "بازگشت به لینک‌ها" : "Back to links"}</Link><h1>{item.title}</h1></div></div>
    <BookmarkEditor locale={locale} initial={bookmarkDto(item)}/><RelatedItems locale={locale} source={{ type: "bookmark", id }} initial={links || []}/></div>;
}
