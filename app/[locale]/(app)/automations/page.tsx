import { requireUser } from "@/src/core/auth/session";
import { automationOverview, templates } from "@/src/modules/automations/service";
import { AutomationBoard } from "@/src/components/ui/AutomationBoard";
import type { Locale } from "@/src/i18n/text";
export default async function AutomationsPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const user = await requireUser(locale);
  return <div className="narrow-page page-stack"><div className="page-heading" data-art="calendar"><h1>
    {locale === "fa" ? "اتوماسیون" : "Automation"}</h1></div>
    <AutomationBoard locale={locale} initial={await automationOverview(user.id)} templates={templates} />
  </div>;
}
