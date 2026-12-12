import { requireUser } from "@/src/core/auth/session";
import { modesOverview } from "@/src/modules/modes/service";
import { ModeBoard } from "@/src/components/ui/ModeBoard";
import type { Locale } from "@/src/i18n/text";

export default async function ModesPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const user = await requireUser(locale);
  return <div className="narrow-page page-stack"><div className="page-heading" data-art="mountain">
    <h1>{locale === "fa" ? "حالت‌های برنامه" : "App modes"}</h1></div>
    <ModeBoard locale={locale} initial={await modesOverview(user.id)} /></div>;
}
