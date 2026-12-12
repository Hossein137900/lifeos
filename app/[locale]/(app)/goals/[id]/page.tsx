import Link from "next/link";
import { notFound } from "next/navigation";
import { ObjectId } from "mongodb";
import { getDb } from "@/src/core/db/client";
import { requireUser } from "@/src/core/auth/session";
import { goalCollection, goalDto, taskCollection, taskDto } from "@/src/modules/goals/repository";
import { goalProgress } from "@/src/modules/goals/manage";
import { listLinks } from "@/src/core/relations/service";
import { GoalEditor } from "@/src/components/ui/GoalEditor";
import { TaskBoard } from "@/src/components/ui/TaskBoard";
import { RelatedItems } from "@/src/components/ui/RelatedItems";
import { GoalPlanBuilder } from "@/src/components/ui/GoalPlanBuilder";
import { listGoalPlanSteps } from "@/src/modules/goals/action-plan";
import { getPreferences } from "@/src/design/preferences";
import { dateMinusDays, localDate } from "@/src/core/time/local-date";
import type { Locale } from "@/src/i18n/text";

export default async function GoalDetail({ params }: { params: Promise<{ locale: Locale; id: string }> }) {
  const { locale, id } = await params;
  const user = await requireUser(locale);
  if (!ObjectId.isValid(id)) notFound();
  const goal = await goalCollection(getDb()).findOne({ _id: new ObjectId(id), ownerId: user.id, deletedAt: { $exists: false } });
  if (!goal) notFound();
  const [progress, tasks, links, prefs, planSteps] = await Promise.all([
    goalProgress(user.id, id),
    taskCollection(getDb()).find({ ownerId: user.id, goalId: goal._id, deletedAt: { $exists: false } }).sort({ updatedAt: -1 }).limit(50).toArray(),
    listLinks(user.id, { type: "goal", id }, locale),
    getPreferences(user.id),
    listGoalPlanSteps(user.id, id),
  ]);
  const start = goal.startDate ?? localDate(new Date(), prefs.timezone);
  const end = goal.endDate ?? dateMinusDays(start, -28);
  return <div className="narrow-page page-stack"><div className="page-heading"><div><Link href={`/${locale}/goals`} className="module-back">{locale === "fa" ? "بازگشت به اهداف" : "Back to goals"}</Link><h1>{goal.title}</h1></div></div>
    <GoalEditor locale={locale} initial={goalDto(goal)} initialProgress={progress}/>
    <GoalPlanBuilder locale={locale} goalId={id} defaultStart={start} defaultEnd={end}
      goalStart={goal.startDate ?? null} goalEnd={goal.endDate ?? null} initialApplied={planSteps}/>
    <TaskBoard locale={locale} initial={tasks.map(taskDto)} goalId={id}/>
    <RelatedItems locale={locale} source={{ type: "goal", id }} initial={links || []}/>
  </div>;
}
