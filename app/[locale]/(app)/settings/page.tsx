import { Settings2 } from "lucide-react";
import { requireUser } from "@/src/core/auth/session";
import { getActiveTheme, getPreferences, listThemes } from "@/src/design/preferences";
import { ThemeEditor } from "@/src/components/ui/ThemeEditor";
import { SessionManager } from "@/src/components/ui/SessionManager";
import { QualityControls } from "@/src/design/QualityControls";
import { text, type Locale } from "@/src/i18n/text";

export default async function SettingsPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const user = await requireUser(locale);
  const [preferences, active, saved] = await Promise.all([
    getPreferences(user.id), getActiveTheme(user.id), listThemes(user.id),
  ]);
  const t = text[locale];
  return <div className="narrow-page page-stack"><div className="page-heading"><div><span className="eyebrow"><Settings2 size={14}/>{t.appearance}</span><h1>{t.settings}</h1><p>{t.tagline}</p></div></div><ThemeEditor locale={locale} activeId={preferences.activeThemeId} activeTokens={active} saved={saved.map((theme) => ({ id: theme._id.toHexString(), name: theme.name, tokens: theme.tokens }))}/><QualityControls locale={locale}/><SessionManager locale={locale}/></div>;
}
