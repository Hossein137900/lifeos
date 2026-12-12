import Link from "next/link";
import { notFound } from "next/navigation";
import { ObjectId } from "mongodb";
import { requireUser } from "@/src/core/auth/session";
import { getPreferences } from "@/src/design/preferences";
import { localDate } from "@/src/core/time/local-date";
import { eventCollection, eventDto, seriesCollection, occurrenceCollection } from "@/src/modules/calendar/service";
import { EventEditor } from "@/src/components/ui/EventEditor";
import type { Locale } from "@/src/i18n/text";

export default async function EventDetail({ params }: { params: Promise<{ locale: Locale; id: string }> }) {
  const { locale, id } = await params;
  const user = await requireUser(locale);
  if (!ObjectId.isValid(id)) notFound();
  const event = await eventCollection().findOne({ _id: new ObjectId(id), ownerId: user.id, deletedAt: { $exists: false } });
  if (!event) notFound();
  const today = localDate(new Date(), (await getPreferences(user.id)).timezone);
  const [series, occurrences] = await Promise.all([
    event.recurrenceId ? seriesCollection().findOne({ _id: event.recurrenceId, ownerId: user.id, deletedAt: { $exists: false } }) : null,
    event.recurrenceId ? occurrenceCollection().find({ ownerId: user.id, seriesId: event.recurrenceId,
      date: { $gte: today } }).sort({ date: 1 }).limit(90).toArray() : [],
  ]);
  const rule = series ? { calendar: series.calendar, frequency: series.frequency, interval: series.interval,
    weekdays: series.weekdays, monthEndPolicy: series.monthEndPolicy, untilDate: series.untilDate } : null;
  return <div className="narrow-page page-stack"><div className="page-heading"><div><Link href={`/${locale}/calendar`} className="module-back">{locale === "fa" ? "بازگشت به تقویم" : "Back to calendar"}</Link><h1>{event.title}</h1></div></div>
    <EventEditor key={event.version} locale={locale} initial={eventDto(event)} initialRule={rule} initialOccurrences={occurrences.map((item) => ({
      id: item._id.toHexString(), date: item.date, title: item.titleOverride || event.title, titleOverride: item.titleOverride,
      startAt: item.startAt?.toISOString() ?? null, status: item.status === "done" ? "scheduled" : item.status, version: item.version }))}/></div>;
}
