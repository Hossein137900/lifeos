import { requireUser } from "@/src/core/auth/session";
import { dashboardConfig, dashboardSummary } from "@/src/modules/dashboard/service";
import { DashboardBoard } from "@/src/components/ui/DashboardBoard";
import type { Locale } from "@/src/i18n/text";

export default async function HomePage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const user = await requireUser(locale);
  const [config, summary] = await Promise.all([dashboardConfig(user.id), dashboardSummary(user.id)]);
  return <DashboardBoard locale={locale} initial={{ ...config, summary }} />;
}
