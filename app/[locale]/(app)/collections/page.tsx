import { requireUser } from "@/src/core/auth/session";
import { listCollections } from "@/src/modules/collections/service";
import { CollectionBoard } from "@/src/components/ui/CollectionBoard";
import { ApiWidgetBoard } from "@/src/components/ui/ApiWidgetBoard";
import { listApiWidgets } from "@/src/modules/collections/api-widgets";
import type { Locale } from "@/src/i18n/text";
export default async function CollectionsPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const user = await requireUser(locale);
  const [collections, widgets] = await Promise.all([listCollections(user.id), listApiWidgets(user.id)]);
  return <div className="narrow-page page-stack"><div className="page-heading" data-art="library"><h1>
    {locale === "fa" ? "مجموعه‌های شخصی" : "Personal collections"}</h1></div>
    <CollectionBoard locale={locale} initial={collections} /><ApiWidgetBoard locale={locale} initial={widgets} /></div>;
}
