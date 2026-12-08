import { notFound } from "next/navigation";
import type { Metadata } from "next";
import "../globals.css";
import { type Locale } from "@/src/i18n/text";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return {
    title: locale === "fa" ? "لایف‌او‌اس" : "LifeOS",
    description: locale === "fa" ? "فضایی خصوصی و آرام برای هدف‌ها و زندگی روزانهٔ شما" : "A calm, private space for your goals and daily life.",
    applicationName: "LifeOS",
  };
}

export async function generateStaticParams() {
  return [{ locale: "fa" }, { locale: "en" }];
}

export default async function LocaleLayout({ children, params }: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (locale !== "fa" && locale !== "en") notFound();
  const language = locale as Locale;
  return <html lang={language} dir={language === "fa" ? "rtl" : "ltr"}>
    <body><a className="skip-link" href="#main">{language === "fa" ? "رفتن به محتوا" : "Skip to content"}</a>{children}</body>
  </html>;
}
