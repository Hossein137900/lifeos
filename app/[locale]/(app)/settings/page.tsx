import { Settings2 } from "lucide-react";
import { requireUser } from "@/src/core/auth/session";
import { getActiveAppearance, getPreferences, listThemes } from "@/src/design/preferences";
import { fileCollection } from "@/src/modules/files/service";
import { ThemeEditor } from "@/src/components/ui/ThemeEditor";
import { SessionManager } from "@/src/components/ui/SessionManager";
import { QualityControls } from "@/src/design/QualityControls";
import { AccountDeletion } from "@/src/components/ui/AccountDeletion";
import { DataPortability } from "@/src/components/ui/DataPortability";
import { text, type Locale } from "@/src/i18n/text";

export default async function SettingsPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const user = await requireUser(locale);
  const [preferences, active, saved, images] = await Promise.all([
    getPreferences(user.id), getActiveAppearance(user.id), listThemes(user.id),
    fileCollection().find({ ownerId: user.id, uploadStatus: "ready",
      mime: { $in: ["image/png", "image/jpeg"] }, deletedAt: { $exists: false } })
      .sort({ createdAt: -1 }).limit(200).toArray(),
  ]);
  const t = text[locale];
  return <div className="narrow-page page-stack"><div className="page-heading" data-art="mountain"><div><span className="eyebrow"><Settings2 size={14}/>{t.appearance}</span><h1>{t.settings}</h1><p>{t.tagline}</p></div></div><ThemeEditor locale={locale} activeId={preferences.activeThemeId}
    activeTokens={active.tokens} activeBackgroundFileId={active.backgroundFileId}
    images={images.map((image) => ({ id: image._id.toHexString(), filename: image.filename }))}
    saved={saved.map((theme) => ({ id: theme._id.toHexString(), name: theme.name, baseThemeId: theme.baseThemeId,
      tokens: theme.tokens, backgroundFileId: theme.backgroundFileId?.toHexString() ?? null }))}/><QualityControls locale={locale}/><SessionManager locale={locale}/><DataPortability locale={locale} email={user.email}/><AccountDeletion locale={locale} email={user.email} ownerId={user.id}/></div>;
}
