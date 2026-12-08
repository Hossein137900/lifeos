import { AuthForm } from "@/src/components/ui/AuthForm";
import type { Locale } from "@/src/i18n/text";
export default async function Register({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params; return <AuthForm locale={locale} mode="register"/>;
}
