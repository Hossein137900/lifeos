import Link from "next/link";
import {
  ArrowUpLeft,
  Bell,
  CheckCircle2,
  CircleDot,
  Plus,
  Target,
} from "lucide-react";
import { getDb } from "@/src/core/db/client";
import { requireUser } from "@/src/core/auth/session";
import {
  goalDto,
  listGoals,
  listOpenTasks,
  taskDto,
} from "@/src/modules/goals/repository";
import { text, type Locale } from "@/src/i18n/text";
import { RefreshButton } from "@/src/components/ui/RefreshButton";

export default async function HomePage({
  params,
}: {
  params: Promise<{ locale: Locale }>;
}) {
  const { locale } = await params;
  const t = text[locale];
  const user = await requireUser(locale);
  const db = getDb();
  const [goals, tasks, notifications] = await Promise.all([
    listGoals(db, user.id, 4),
    listOpenTasks(db, user.id, 5),
    db
      .collection("notifications")
      .find({ ownerId: user.id })
      .sort({ createdAt: -1 })
      .limit(4)
      .toArray(),
  ]);
  const date = new Intl.DateTimeFormat(
    locale === "fa" ? "fa-IR-u-ca-persian" : "en-US",
    {
      timeZone: "Asia/Tehran",
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
    },
  ).format(new Date());
  return (
    <div className="page-stack">
      <section className="hero-panel glass-panel">
        <div className="hero-copy">
          <span className="eyebrow">
            <CircleDot size={13} /> {date}
          </span>
          <h1>{t.welcome}</h1>
          <p>{t.welcomeSub}</p>
          <Link className="primary-button" href={`/${locale}/goals/new`}>
            <Plus size={19} />
            {t.newGoal}
          </Link>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="orb orb-outer">
            <div className="orb orb-middle">
              <div className="orb orb-inner">
                <Target size={42} />
              </div>
            </div>
          </div>
          <span className="orbit-dot orbit-dot-one" />
          <span className="orbit-dot orbit-dot-two" />
        </div>
      </section>
      <div className="stat-grid">
        <div className="stat-card glass-panel">
          <span className="stat-icon blue">
            <Target size={21} />
          </span>
          <div>
            <small>{t.recentGoals}</small>
            <strong>
              {new Intl.NumberFormat(locale).format(goals.length)}
            </strong>
          </div>
        </div>
        <div className="stat-card glass-panel">
          <span className="stat-icon purple">
            <CheckCircle2 size={21} />
          </span>
          <div>
            <small>{t.openTasks}</small>
            <strong>
              {new Intl.NumberFormat(locale).format(tasks.length)}
            </strong>
          </div>
        </div>
        <div className="stat-card glass-panel">
          <span className="stat-icon rose">
            <Bell size={21} />
          </span>
          <div>
            <small>{t.notifications}</small>
            <strong>
              {new Intl.NumberFormat(locale).format(notifications.length)}
            </strong>
          </div>
        </div>
      </div>
      <div className="dashboard-grid">
        <section className="content-card glass-panel">
          <div className="section-heading">
            <div>
              <span className="section-kicker">01 / {t.journey}</span>
              <h2>{t.recentGoals}</h2>
            </div>
            <Link href={`/${locale}/goals`} className="text-link">
              {t.viewAll}
              <ArrowUpLeft size={16} />
            </Link>
          </div>
          {goals.length ? (
            <div className="item-list">
              {goals.map((goal, index) => (
                <Link
                  className="list-row"
                  href={`/${locale}/goals`}
                  key={goal._id.toHexString()}
                >
                  <span className="row-index">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="row-main">
                    <strong>{goalDto(goal).title}</strong>
                    <small>{goal.description || t.step}</small>
                  </span>
                  <span className="row-arrow">↗</span>
                </Link>
              ))}
            </div>
          ) : (
            <p className="empty-message">{t.emptyGoals}</p>
          )}
        </section>
        <section className="content-card glass-panel">
          <div className="section-heading">
            <div>
              <span className="section-kicker">02 / {t.todayDate}</span>
              <h2>{t.openTasks}</h2>
            </div>
            <Link href={`/${locale}/today`} className="text-link">
              {t.viewAll}
              <ArrowUpLeft size={16} />
            </Link>
          </div>
          {tasks.length ? (
            <div className="item-list">
              {tasks.map((task) => (
                <div className="list-row" key={task._id.toHexString()}>
                  <span className="task-ring" />
                  <span className="row-main">
                    <strong>{taskDto(task).title}</strong>
                    <small>{t.goals}</small>
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="empty-message">{t.emptyTasks}</p>
          )}
        </section>
      </div>
      <section className="content-card glass-panel" id="notifications">
        <div className="section-heading">
          <div>
            <span className="section-kicker">03 / {t.overview}</span>
            <h2>{t.notifications}</h2>
          </div>
          <RefreshButton label={t.refresh} />
        </div>
        {notifications.length ? (
          <div className="notification-list">
            {notifications.map((item) => (
              <div className="notification-row" key={item._id.toHexString()}>
                <span className="notification-dot" />
                <div>
                  <strong>{item.title as string}</strong>
                  <p>{item.message as string}</p>
                </div>
                <time>
                  {new Intl.DateTimeFormat(
                    locale === "fa" ? "fa-IR" : "en-US",
                    { timeZone: "Asia/Tehran", dateStyle: "medium" },
                  ).format(item.createdAt as Date)}
                </time>
              </div>
            ))}
          </div>
        ) : (
          <p className="empty-message">{t.emptyNotifications}</p>
        )}
      </section>
    </div>
  );
}
