import { CalendarDays } from "lucide-react";
import { getDb } from "@/src/core/db/client";
import { requireUser } from "@/src/core/auth/session";
import { listOpenTasks, taskDto } from "@/src/modules/goals/repository";
import { text, type Locale } from "@/src/i18n/text";
import { TaskList } from "@/src/components/ui/TaskList";

export default async function TodayPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const user = await requireUser(locale);
  const tasks = await listOpenTasks(getDb(), user.id, 50);
  const t = text[locale];
  return <div className="narrow-page page-stack"><div className="page-heading"><div><span className="eyebrow"><CalendarDays size={14}/>{t.todayDate}</span><h1>{t.today}</h1><p>{t.openTasks}</p></div></div><TaskList locale={locale} initial={tasks.map(taskDto)}/></div>;
}
