import { AuthForm } from "@/src/components/ui/AuthForm";
import type { Locale } from "@/src/i18n/text";
export const instant = false;
export default async function Reset({ params, searchParams }: { params: Promise<{ locale: Locale }>; searchParams: Promise<{ token?: string }> }) {
  const [{ locale }, { token }] = await Promise.all([params, searchParams]);
  return <AuthForm locale={locale} mode="reset" token={token}/>;
}
