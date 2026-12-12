import { requireUser } from "@/src/core/auth/session";
import { getPreferences } from "@/src/design/preferences";
import { localDate } from "@/src/core/time/local-date";
import { listCalendar } from "@/src/modules/calendar/service";
import { CalendarBoard } from "@/src/components/ui/CalendarBoard";
import type { Locale } from "@/src/i18n/text";

export default async function CalendarPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const user = await requireUser(locale);
  const timezone = (await getPreferences(user.id)).timezone;
  const today = localDate(new Date(), timezone);
  const data = await listCalendar(user.id, today, today, locale);
  return <div className="narrow-page page-stack"><div className="page-heading" data-art="calendar"><h1>{locale === "fa" ? "تقویم" : "Calendar"}</h1></div>
    <CalendarBoard locale={locale} today={today} timezone={timezone} initial={data.items}/></div>;
}
