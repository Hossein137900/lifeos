import { Suspense } from "react";
import { requireUser } from "@/src/core/auth/session";
import { getActiveAppearance } from "@/src/design/preferences";
import { AppShell } from "@/src/components/shell/AppShell";
import { type Locale } from "@/src/i18n/text";

async function PrivateShell({ children, locale }: { children: React.ReactNode; locale: Locale }) {
  const user = await requireUser(locale);
  const appearance = await getActiveAppearance(user.id);
  return <AppShell locale={locale} userId={user.id} userName={user.name || user.email}
    theme={appearance.tokens} backgroundFileId={appearance.backgroundFileId}>{children}</AppShell>;
}

export default async function PrivateLayout({ children, params }: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale: value } = await params;
  const locale: Locale = value === "en" ? "en" : "fa";
  return <Suspense fallback={<div className="loading-screen">LifeOS</div>}><PrivateShell locale={locale}>{children}</PrivateShell></Suspense>;
}
