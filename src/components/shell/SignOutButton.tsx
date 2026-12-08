"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { authClient } from "@/src/core/auth/client";
import { clearPrivateClientState } from "@/src/pwa/client-state";
import { text, type Locale } from "@/src/i18n/text";

export function SignOutButton({ locale }: { locale: Locale }) {
  const router = useRouter();
  return <button className="icon-button signout" type="button" title={text[locale].signOut} aria-label={text[locale].signOut} onClick={async () => {
    try {
      await authClient.signOut();
    } finally {
      await clearPrivateClientState().catch(() => undefined);
      router.replace(`/${locale}/login`);
      router.refresh();
    }
  }}><LogOut size={18} /></button>;
}
