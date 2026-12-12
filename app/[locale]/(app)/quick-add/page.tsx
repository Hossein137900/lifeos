import { requireUser } from "@/src/core/auth/session";
import { inboxCollection, inboxDto } from "@/src/modules/inbox/service";
import { QuickCapture } from "@/src/components/ui/QuickCapture";
import { accountCollection, accountDto } from "@/src/modules/finance/service";
import type { Locale } from "@/src/i18n/text";

export default async function QuickAddPage({
  params,
}: {
  params: Promise<{ locale: Locale }>;
}) {
  const { locale } = await params;
  const user = await requireUser(locale);
  const items = await inboxCollection()
    .find({
      ownerId: user.id,
      convertedTo: null,
      deletedAt: { $exists: false },
    })
    .sort({ createdAt: -1 })
    .limit(50)
    .toArray();
  const accounts = await accountCollection().find({ ownerId: user.id, deletedAt: { $exists: false } })
    .sort({ createdAt: 1 }).limit(50).toArray();
  const recent = await inboxCollection().find({ ownerId: user.id, deletedAt: { $exists: false } })
    .sort({ createdAt: -1 }).limit(12).project<{ kind: "text" | "task" | "link" | "expense" | "file" | "photo" | "audio" }>({ kind: 1 }).toArray();
  return (
    <div className="narrow-page page-stack">
      <div className="page-heading" data-art="tasks">
        <h1>
          {locale === "fa" ? "ثبت سریع و اینباکس" : "Quick capture and inbox"}
        </h1>
      </div>
      <QuickCapture locale={locale} initial={items.map(inboxDto)} accounts={accounts.map(accountDto)}
        recentKinds={[...new Set(recent.map((item) => item.kind))].slice(0, 4)} />
    </div>
  );
}
