import { notFound } from "next/navigation";
import type { Metadata } from "next";
import "../globals.css";
import "../visuals.css";
import "../toast.css";
import { type Locale } from "@/src/i18n/text";
import { PwaLaunchOverlay } from "@/src/pwa/PwaLaunchOverlay";
import { FormFieldFeedback } from "@/src/components/ui/FormFieldFeedback";
import { ToastCenter } from "@/src/components/ui/ToastCenter";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return {
    title: locale === "fa" ? "لایف‌او‌اس" : "LifeOS",
    description: locale === "fa" ? "فضایی خصوصی و آرام برای هدف‌ها و زندگی روزانهٔ شما" : "A calm, private space for your goals and daily life.",
    applicationName: "LifeOS",
    icons: { icon: "/icon.svg", apple: "/apple-icon.png" },
    appleWebApp: {
      title: "LifeOS",
      statusBarStyle: "black",
      startupImage: [{
        url: "/pwa/startup-iphone13.png",
        media: "(device-width: 390px) and (device-height: 844px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)",
      }],
    },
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
    <body><PwaLaunchOverlay locale={language} /><FormFieldFeedback locale={language} /><ToastCenter locale={language} /><a className="skip-link" href="#main">{language === "fa" ? "رفتن به محتوا" : "Skip to content"}</a>{children}</body>
  </html>;
}
