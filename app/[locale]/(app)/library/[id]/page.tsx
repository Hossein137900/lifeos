import { notFound } from "next/navigation";
import { requireUser } from "@/src/core/auth/session";
import { getBook } from "@/src/modules/library/service";
import { listLinks } from "@/src/core/relations/service";
import { BookReader } from "@/src/components/ui/BookReader";
import { RelatedItems } from "@/src/components/ui/RelatedItems";
import type { Locale } from "@/src/i18n/text";

export default async function BookPage({ params }: { params: Promise<{ locale: Locale; id: string }> }) {
  const { locale, id } = await params;
  const user = await requireUser(locale);
  const book = await getBook(user.id, id);
  if (!book) notFound();
  const links = await listLinks(user.id, { type: "book", id }, locale);
  return <div className="narrow-page page-stack"><div className="page-heading"><h1>{book.title}</h1></div>
    <BookReader locale={locale} initial={book} />
    <RelatedItems source={{ type: "book", id }} locale={locale} initial={links ?? []} />
  </div>;
}
