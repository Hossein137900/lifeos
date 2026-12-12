import { requireUser } from "@/src/core/auth/session";
import { notificationCollection, notificationDto, notificationPreferences,
  reminderCollection, reminderDto } from "@/src/modules/notifications/service";
import { NotificationCenter } from "@/src/components/ui/NotificationCenter";
import type { Locale } from "@/src/i18n/text";

export default async function NotificationsPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const user = await requireUser(locale);
  const [notifications, reminders, preferences] = await Promise.all([
    notificationCollection().find({ ownerId: user.id }).sort({ _id: -1 }).limit(30).toArray(),
    reminderCollection().find({ ownerId: user.id, status: { $in: ["queued", "leased"] } })
      .sort({ dueAt: 1 }).limit(30).toArray(),
    notificationPreferences(user.id),
  ]);
  return <div className="narrow-page page-stack">
    <div className="page-heading" data-art="calendar"><h1>{locale === "fa" ? "اعلان‌ها و یادآورها" : "Notifications and reminders"}</h1></div>
    <NotificationCenter locale={locale} ownerId={user.id} initialNotifications={notifications.map((item) => notificationDto(item))}
      initialReminders={reminders.map(reminderDto)} initialPreferences={preferences} />
  </div>;
}
