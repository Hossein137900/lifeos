import { Search } from "lucide-react";
import { SearchBox } from "@/src/components/ui/SearchBox";
import { text, type Locale } from "@/src/i18n/text";

export default async function SearchPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const t = text[locale];
  return <div className="narrow-page page-stack"><div className="page-heading" data-art="mountain"><div><span className="eyebrow"><Search size={14}/>{t.overview}</span><h1>{t.search}</h1><p>{t.searchHint}</p></div></div><SearchBox locale={locale}/></div>;
}
