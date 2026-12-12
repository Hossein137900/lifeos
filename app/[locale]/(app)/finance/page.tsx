import { requireUser } from "@/src/core/auth/session";
import { financeOverview, budgetReport } from "@/src/modules/finance/service";
import { FinanceBoard } from "@/src/components/ui/FinanceBoard";
import type { Locale } from "@/src/i18n/text";

export default async function FinancePage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const user = await requireUser(locale);
  const today = new Date().toISOString().slice(0, 10);
  const [overview, budgets] = await Promise.all([financeOverview(user.id), budgetReport(user.id, today.slice(0, 8) + "01", today)]);
  return <div className="narrow-page page-stack"><div className="page-heading" data-art="finance">
    <h1>{locale === "fa" ? "حساب‌ها و دخل‌وخرج" : "Accounts and finances"}</h1></div>
    <FinanceBoard locale={locale} initial={overview} initialBudgets={budgets} today={today} />
  </div>;
}
