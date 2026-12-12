import Link from "next/link";
import { notFound } from "next/navigation";
import { ObjectId } from "mongodb";
import { requireUser } from "@/src/core/auth/session";
import { getDb } from "@/src/core/db/client";
import { getPreferences } from "@/src/design/preferences";
import { localDate } from "@/src/core/time/local-date";
import { habitCollection, habitEntryCollection, habitSummary } from "@/src/modules/habits/service";
import { goalCollection, goalDto } from "@/src/modules/goals/repository";
import { HabitEditor } from "@/src/components/ui/HabitEditor";
import type { Locale } from "@/src/i18n/text";

export default async function HabitDetail({ params }: { params: Promise<{ locale: Locale; id: string }> }) {
  const { locale, id } = await params;
  const user = await requireUser(locale);
  if (!ObjectId.isValid(id)) notFound();
  const habit = await habitCollection().findOne({ _id: new ObjectId(id), ownerId: user.id, deletedAt: { $exists: false } });
  if (!habit) notFound();
  const [entries, goals, preferences] = await Promise.all([
    habitEntryCollection().find({ ownerId: user.id, habitId: habit._id }).sort({ occurrenceDate: -1 }).limit(90).toArray(),
    goalCollection(getDb()).find({ ownerId: user.id, deletedAt: { $exists: false } }).sort({ updatedAt: -1 }).limit(50).toArray(),
    getPreferences(user.id),
  ]);
  const summary = await habitSummary(user.id, habit, localDate(new Date(), preferences.timezone));
  return <div className="narrow-page page-stack"><div className="page-heading"><div><Link href={`/${locale}/habits`} className="module-back">{locale === "fa" ? "بازگشت به عادت‌ها" : "Back to habits"}</Link><h1>{habit.title}</h1></div></div>
    <HabitEditor locale={locale} initial={summary} goals={goals.map(goalDto)} entries={entries.map((entry) => ({ occurrenceDate: entry.occurrenceDate, count: entry.count, version: entry.version }))}/></div>;
}
