import { requireUser } from "@/src/core/auth/session";
import { getPreferences } from "@/src/design/preferences";
import { localDate } from "@/src/core/time/local-date";
import { habitCollection, habitSummary } from "@/src/modules/habits/service";
import { HabitBoard } from "@/src/components/ui/HabitBoard";
import { RoutineBoard } from "@/src/components/ui/RoutineBoard";
import { listRoutines } from "@/src/modules/habits/routines";
import type { Locale } from "@/src/i18n/text";

export default async function HabitsPage({
  params,
}: {
  params: Promise<{ locale: Locale }>;
}) {
  const { locale } = await params;
  const user = await requireUser(locale);
  const today = localDate(new Date(), (await getPreferences(user.id)).timezone);
  const habits = await habitCollection()
    .find({ ownerId: user.id, deletedAt: { $exists: false } })
    .sort({ updatedAt: -1 })
    .limit(50)
    .toArray();
  const items = await Promise.all(
    habits.map((item) => habitSummary(user.id, item, today)),
  );
  const routines = await listRoutines(user.id, today);
  return (
    <div className="narrow-page page-stack">
      <div className="page-heading" data-art="calendar">
        <h1>{locale === "fa" ? "عادت‌ها و روتین" : "Habits and routines"}</h1>
      </div>
      <HabitBoard locale={locale} initial={items} today={today} />
      <RoutineBoard locale={locale} initial={routines} />
    </div>
  );
}
