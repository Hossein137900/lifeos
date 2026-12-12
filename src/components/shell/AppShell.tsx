import Link from "next/link";
import {
  Bell,
  Compass,
  House,
  Plus,
  Search,
  Sparkles,
  Target,
  CalendarDays,
  Settings2,
  ListTodo,
  FolderKanban,
  StickyNote,
  Link2,
  BookOpen,
  FolderOpen,
  TrendingUp,
  Repeat2,
} from "lucide-react";
import { text, type Locale } from "@/src/i18n/text";
import { type ThemeTokens, themeVariables } from "@/src/design/themes";
import { SignOutButton } from "./SignOutButton";
import { ShellNavLink } from "./ShellNavLink";
import { ServiceWorkerRegistration } from "@/src/pwa/ServiceWorkerRegistration";
import { QualityBoot } from "@/src/design/QualityControls";
import { AudioProvider } from "@/src/components/ui/AudioEngine";
import { OfflineSyncStatus } from "@/src/components/ui/OfflineSyncStatus";
import { NumericInputGuard } from "@/src/components/ui/NumericInputGuard";

export function AppShell({
  locale,
  userName,
  userId,
  theme,
  backgroundFileId,
  children,
}: {
  locale: Locale;
  userName: string;
  userId: string;
  theme: ThemeTokens;
  backgroundFileId: string | null;
  children: React.ReactNode;
}) {
  const t = text[locale];
  const nav = [
    { href: `/${locale}`, icon: House, label: t.home },
    { href: `/${locale}/today`, icon: CalendarDays, label: t.today },
    { href: `/${locale}/quick-add`, icon: Plus, label: t.add },
    { href: `/${locale}/search`, icon: Search, label: t.search },
    { href: `/${locale}/more`, icon: Compass, label: t.more },
  ];
  const sections = [
    { href: `/${locale}/goals`, icon: Target, label: t.goals },
    { href: `/${locale}/tasks`, icon: ListTodo, label: locale === "fa" ? "کارها" : "Tasks" },
    { href: `/${locale}/projects`, icon: FolderKanban, label: locale === "fa" ? "پروژه‌ها" : "Projects" },
    { href: `/${locale}/calendar`, icon: CalendarDays, label: locale === "fa" ? "تقویم" : "Calendar" },
    { href: `/${locale}/habits`, icon: Repeat2, label: locale === "fa" ? "عادت‌ها" : "Habits" },
    { href: `/${locale}/notes`, icon: StickyNote, label: locale === "fa" ? "یادداشت‌ها" : "Notes" },
    { href: `/${locale}/bookmarks`, icon: Link2, label: locale === "fa" ? "لینک‌ها" : "Links" },
    { href: `/${locale}/library`, icon: BookOpen, label: locale === "fa" ? "کتابخانه" : "Library" },
    { href: `/${locale}/files`, icon: FolderOpen, label: locale === "fa" ? "فایل‌ها" : "Files" },
    { href: `/${locale}/market`, icon: TrendingUp, label: locale === "fa" ? "بازار" : "Market" },
  ];
  return (
    <AudioProvider ownerId={userId} locale={locale}><div
      className="app-shell"
      data-has-wallpaper={Boolean(backgroundFileId)}
      style={{ ...themeVariables(theme), "--app-wallpaper": backgroundFileId
        ? `url("/api/files/${backgroundFileId}/thumbnail")` : "none" } as React.CSSProperties}
    >
      <ServiceWorkerRegistration />
      <NumericInputGuard />
      <QualityBoot />
      <OfflineSyncStatus ownerId={userId} locale={locale} />
      <div className="ambient ambient-one" aria-hidden="true" />
      <div className="ambient ambient-two" aria-hidden="true" />
      <div className="shell-grid">
        <aside
          className="sidebar glass-panel"
          aria-label={locale === "fa" ? "ناوبری اصلی" : "Main navigation"}
        >
          <Link href={`/${locale}`} className="brand">
            <span className="brand-mark">
              <Sparkles size={20} />
            </span>
            <span>
              <strong>{t.app}</strong>
              <small>{t.tagline}</small>
            </span>
          </Link>
          <div className="sidebar-scroll">
            <div className="sidebar-label">{t.overview}</div>
            <nav className="sidebar-nav" aria-label={t.overview}>
              {nav.map(({ href, icon: Icon, label }) => (
                <ShellNavLink className="side-link" key={href} href={href}>
                  <Icon size={18} />
                  <span>{label}</span>
                </ShellNavLink>
              ))}
            </nav>
            <div className="sidebar-label">{locale === "fa" ? "بخش‌ها" : "Sections"}</div>
            <nav className="sidebar-nav" aria-label={locale === "fa" ? "بخش‌ها" : "Sections"}>
              {sections.map(({ href, icon: Icon, label }) => (
                <ShellNavLink className="side-link" key={href} href={href}>
                  <Icon size={18} />
                  <span>{label}</span>
                </ShellNavLink>
              ))}
            </nav>
          </div>
          <nav className="sidebar-footer-links" aria-label={t.settings}>
            <ShellNavLink className="side-link" href={`/${locale}/settings`}>
              <Settings2 size={18} /><span>{t.settings}</span>
            </ShellNavLink>
          </nav>
          <div className="sidebar-account">
            <span className="avatar">
              {userName.trim().slice(0, 1).toUpperCase() || "L"}
            </span>
            <div>
              <strong>{userName}</strong>
              <small>{t.welcomeBack}</small>
            </div>
            <SignOutButton locale={locale} ownerId={userId} />
          </div>
        </aside>
        <div className="content-column">
          <header className="topbar">
            <div className="topbar-breadcrumb">
              <Sparkles size={17} /> {t.app}
              <span>/</span>
              {t.dashboard}
            </div>
            <div className="topbar-actions">
              <Link href={`/${locale}/settings`} aria-label={t.settings}>
                <Settings2 size={18} />
              </Link>
              <Link
                href={`/${locale}/notifications`}
                aria-label={t.notifications}
              >
                <Bell size={18} />
              </Link>
              <span className="mobile-signout"><SignOutButton locale={locale} ownerId={userId} /></span>
              <span className="topbar-avatar">
                {userName.trim().slice(0, 1).toUpperCase() || "L"}
              </span>
            </div>
          </header>
          <main id="main" className="main-content">
            {children}
          </main>
        </div>
      </div>
      <nav
        className="bottom-nav"
        aria-label={locale === "fa" ? "ناوبری پایین" : "Bottom navigation"}
      >
        {nav.map(({ href, icon: Icon, label }, index) => (
          <ShellNavLink
            key={href}
            className={index === 2 ? "bottom-link bottom-add" : "bottom-link"}
            href={href}
          >
            <Icon size={index === 2 ? 24 : 20} />
            <span>{label}</span>
          </ShellNavLink>
        ))}
      </nav>
    </div></AudioProvider>
  );
}
