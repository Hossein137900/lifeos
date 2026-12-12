import { CalendarDays } from "lucide-react";
import { getDb } from "@/src/core/db/client";
import { requireUser } from "@/src/core/auth/session";
import { listOpenTasks, taskDto } from "@/src/modules/goals/repository";
import { text, type Locale } from "@/src/i18n/text";
import { TaskList } from "@/src/components/ui/TaskList";
import Link from "next/link";
import { getPreferences } from "@/src/design/preferences";
import { localDate } from "@/src/core/time/local-date";
import { listCalendar } from "@/src/modules/calendar/service";

export default async function TodayPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const user = await requireUser(locale);
  const tasks = await listOpenTasks(getDb(), user.id, 50);
  const today = localDate(new Date(), (await getPreferences(user.id)).timezone);
  const calendar = await listCalendar(user.id, today, today, locale);
  const events = calendar.items.filter((item) => item.sourceType !== "task");
  const t = text[locale];
  return <div className="narrow-page page-stack"><div className="page-heading" data-art="tasks"><div><span className="eyebrow"><CalendarDays size={14}/>{t.todayDate}</span><h1>{t.today}</h1><p>{t.openTasks}</p></div><Link className="secondary-button" href={`/${locale}/calendar`}>{locale === "fa" ? "تقویم" : "Calendar"}</Link></div>
    <section className="content-card glass-panel module-section"><h2>{locale === "fa" ? "رویدادهای امروز" : "Today’s events"}</h2>{events.length ? <div className="item-list">{events.map((item) => <Link className="list-row" href={item.href} key={item.id}><span className="row-main"><strong>{item.title}</strong><small>{item.allDay ? (locale === "fa" ? "تمام روز" : "All day") : item.startAt ? new Date(item.startAt).toLocaleTimeString(locale === "fa" ? "fa-IR" : "en-US", { timeZone: calendar.timezone, hour: "2-digit", minute: "2-digit" }) : ""}</small></span></Link>)}</div> : <p className="empty-message">{locale === "fa" ? "رویدادی برای امروز نیست." : "No events today."}</p>}</section>
    <TaskList locale={locale} initial={tasks.map(taskDto)}/></div>;
}
