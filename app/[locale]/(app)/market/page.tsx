import { requireUser } from "@/src/core/auth/session";
import { marketOverview } from "@/src/modules/market/service";
import { MarketBoard } from "@/src/components/ui/MarketBoard";
import type { Locale } from "@/src/i18n/text";

export default async function MarketPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const user = await requireUser(locale);
  const overview = await marketOverview(user.id);
  return <div className="narrow-page page-stack"><div className="page-heading" data-art="finance">
    <h1>{locale === "fa" ? "بازار دلار و طلا" : "Dollar and gold market"}</h1></div>
    <MarketBoard locale={locale} initial={overview} />
  </div>;
}
