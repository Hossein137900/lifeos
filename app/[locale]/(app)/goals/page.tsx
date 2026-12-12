import Link from "next/link";
import { Plus, Target } from "lucide-react";
import { requireUser } from "@/src/core/auth/session";
import { getDb } from "@/src/core/db/client";
import { listGoals, goalDto } from "@/src/modules/goals/repository";
import { text, type Locale } from "@/src/i18n/text";

export default async function GoalsPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const user = await requireUser(locale);
  const goals = await listGoals(getDb(), user.id, 50);
  const t = text[locale];
  return <div className="page-stack"><div className="page-heading" data-art="goals"><div><span className="eyebrow"><Target size={14}/>{t.journey}</span><h1>{t.goals}</h1><p>{t.welcomeSub}</p></div><Link className="primary-button" href={`/${locale}/goals/new`}><Plus size={18}/>{t.newGoal}</Link></div><section className="content-card glass-panel">{goals.length ? <div className="item-list">{goals.map((goal, index) => <div className="list-row" key={goal._id.toHexString()}><span className="row-index">{String(index + 1).padStart(2, "0")}</span><span className="row-main"><Link href={`/${locale}/goals/${goal._id.toHexString()}`}><strong>{goalDto(goal).title}</strong></Link><small>{goal.description || t.step}</small></span><span className="row-arrow">✦</span></div>)}</div> : <div className="empty-block"><Target size={30}/><p>{t.emptyGoals}</p><Link href={`/${locale}/goals/new`} className="primary-button">{t.newGoal}</Link></div>}</section></div>;
}
