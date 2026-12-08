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
} from "lucide-react";
import { text, type Locale } from "@/src/i18n/text";
import { type ThemeTokens, themeVariables } from "@/src/design/themes";
import { SignOutButton } from "./SignOutButton";
import { ServiceWorkerRegistration } from "@/src/pwa/ServiceWorkerRegistration";
import { QualityBoot } from "@/src/design/QualityControls";

export function AppShell({
  locale,
  userName,
  theme,
  children,
}: {
  locale: Locale;
  userName: string;
  theme: ThemeTokens;
  children: React.ReactNode;
}) {
  const t = text[locale];
  const nav = [
    { href: `/${locale}`, icon: House, label: t.home },
    { href: `/${locale}/today`, icon: CalendarDays, label: t.today },
    { href: `/${locale}/goals/new`, icon: Plus, label: t.add },
    { href: `/${locale}/search`, icon: Search, label: t.search },
    { href: `/${locale}/more`, icon: Compass, label: t.more },
  ];
  return (
    <div
      className="app-shell"
      style={themeVariables(theme) as React.CSSProperties}
    >
      <ServiceWorkerRegistration />
    <QualityBoot />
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
          <div className="sidebar-label">{t.overview}</div>
          <nav className="sidebar-nav">
            {nav.map(({ href, icon: Icon, label }) => (
              <Link className="side-link" key={href} href={href}>
                <Icon size={19} />
                <span>{label}</span>
              </Link>
            ))}
          </nav>
          <div className="sidebar-spacer" />
          <Link className="side-link" href={`/${locale}/goals`}>
            <Target size={19} />
            {t.goals}
          </Link>
          <Link className="side-link" href={`/${locale}/settings`}>
            <Settings2 size={19} />
            {t.settings}
          </Link>
          <div className="sidebar-account">
            <span className="avatar">
              {userName.trim().slice(0, 1).toUpperCase() || "L"}
            </span>
            <div>
              <strong>{userName}</strong>
              <small>{t.welcomeBack}</small>
            </div>
            <SignOutButton locale={locale} />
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
                href={`/${locale}#notifications`}
                aria-label={t.notifications}
              >
                <Bell size={18} />
              </Link>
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
          <Link
            key={href}
            className={index === 2 ? "bottom-link bottom-add" : "bottom-link"}
            href={href}
          >
            <Icon size={index === 2 ? 24 : 20} />
            <span>{label}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
