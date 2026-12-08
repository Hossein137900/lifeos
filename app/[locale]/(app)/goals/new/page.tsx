import { GoalForm } from "@/src/components/ui/GoalForm";
import { text, type Locale } from "@/src/i18n/text";

export default async function NewGoalPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const t = text[locale];
  return <div className="narrow-page page-stack"><div className="page-heading"><div><span className="eyebrow">{t.journey}</span><h1>{t.newGoal}</h1><p>{t.welcomeSub}</p></div></div><GoalForm locale={locale}/></div>;
}
