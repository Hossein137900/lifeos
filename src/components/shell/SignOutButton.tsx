"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { authClient } from "@/src/core/auth/client";
import {
  clearPrivateClientState,
  pendingOfflineCount,
} from "@/src/pwa/client-state";
import { disconnectPushBrowser } from "@/src/components/ui/PushSetup";
import { text, type Locale } from "@/src/i18n/text";

export function SignOutButton({
  locale,
  ownerId,
}: {
  locale: Locale;
  ownerId: string;
}) {
  const router = useRouter();
  return (
    <button
      className="icon-button signout"
      type="button"
      title={text[locale].signOut}
      aria-label={text[locale].signOut}
      onClick={async () => {
        let pending: number;
        try { pending = await pendingOfflineCount(ownerId); }
        catch { window.alert(locale === "fa" ? "وضعیت تغییرات آفلاین بررسی نشد. دوباره تلاش کنید." :
          "Could not check offline changes. Please try again."); return; }
        if (
          pending &&
          !window.confirm(
            locale === "fa"
              ? `${pending} تغییر ارسال‌نشده روی این دستگاه دارید. با خروج، این تغییرات محفوظ می‌مانند و پس از ورود دوباره همگام می‌شوند. خارج می‌شوید؟`
              : `You have ${pending} unsent changes on this device. They will be kept and synced after you sign in again. Sign out?`,
          )
        )
          return;
        try {
          await disconnectPushBrowser().catch(() => undefined);
          const result = await authClient.signOut();
          if (result.error) throw new Error("SIGN_OUT_FAILED");
          await clearPrivateClientState(ownerId).catch(() => undefined);
          router.replace(`/${locale}/login`);
          router.refresh();
        } catch { window.alert(locale === "fa" ? "خروج انجام نشد. اتصال را بررسی کنید." :
          "Sign out failed. Check your connection."); }
      }}
    >
      <LogOut size={18} />
    </button>
  );
}
