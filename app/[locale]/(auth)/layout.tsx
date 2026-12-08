import Link from "next/link";
import { Sparkles } from "lucide-react";
import { text, type Locale } from "@/src/i18n/text";

export default async function AuthLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale: value } = await params;
  const locale: Locale = value === "en" ? "en" : "fa";
  return (
    <div className="auth-shell">
      <div className="ambient ambient-one" />
      <div className="ambient ambient-two" />
      <header className="auth-topbar">
        <Link href={`/${locale}`} className="brand">
          <span className="brand-mark">
            <Sparkles size={20} />
          </span>
          <strong>{text[locale].app}</strong>
        </Link>
        <div className="auth-language">
          <Link href="/fa/login" lang="fa">
            فارسی
          </Link>
          <span>·</span>
          <Link href="/en/login" lang="en">
            English
          </Link>
        </div>
      </header>
      <main id="main" className="auth-main">
        {children}
      </main>
    </div>
  );
}
