"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { authClient } from "@/src/core/auth/client";
import { disconnectPushBrowser } from "@/src/components/ui/PushSetup";
import { clearPrivateClientState } from "@/src/pwa/client-state";
import { toast } from "@/src/components/ui/toast";
import type { Locale } from "@/src/i18n/text";

export function AccountDeletion({
  locale,
  email,
  ownerId,
}: {
  locale: Locale;
  email: string;
  ownerId: string;
}) {
  const fa = locale === "fa";
  const router = useRouter();
  const [ready, setReady] = useState(false);
  useEffect(() => { const frame = requestAnimationFrame(() => setReady(true)); return () => cancelAnimationFrame(frame); }, []);
  const [confirmation, setConfirmation] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (confirmation !== email || !password) {
      toast.warning(fa ? "برای حذف حساب، ایمیل و رمز عبور را وارد کنید." : "Enter the account email and password before deletion.");
      setError(
        fa
          ? "ایمیل حساب و رمز عبور را وارد کنید."
          : "Enter the account email and password.",
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await authClient.deleteUser({ password });
      if (result.error || result.data?.message !== "User deleted") {
        toast.error(fa ? "حذف حساب انجام نشد. رمز عبور و اتصال را بررسی کنید." : "Could not delete the account. Check your password and connection.");
        setError(
          fa
            ? "حذف انجام نشد. رمز عبور و اتصال را بررسی کنید."
            : "Deletion failed. Check your password and connection.",
        );
        return;
      }
      await disconnectPushBrowser().catch(() => undefined);
      await clearPrivateClientState(ownerId, false).catch(() => undefined);
      toast.success(fa ? "حساب شما حذف شد." : "Your account was deleted.");
      router.replace(`/${locale}/login`);
      router.refresh();
    } catch {
      toast.error(fa ? "حذف حساب انجام نشد. دوباره تلاش کنید." : "Could not delete the account. Try again.");
      setError(
        fa ? "حذف انجام نشد. دوباره تلاش کنید." : "Deletion failed. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="content-card glass-panel">
      <div className="section-heading">
        <div>
          <span className="section-kicker">05 / {fa ? "حساب" : "Account"}</span>
          <h2>{fa ? "حذف حساب و داده‌ها" : "Delete account and data"}</h2>
        </div>
      </div>
      <p>
        {fa
          ? "این کار حساب شما را حذف می‌کند. فایل‌ها و داده‌های وابسته در پس‌زمینه پاک می‌شوند و قابل بازگردانی نیستند."
          : "This removes your account. Files and related data are deleted in the background and cannot be recovered."}
      </p>
      <form onSubmit={submit} className="form-stack">
        <label>
          {fa
            ? "برای تأیید، ایمیل حساب را وارد کنید"
            : "Enter your account email to confirm"}
          <input
            type="email"
            disabled={!ready}
            autoComplete="off"
            dir="ltr"
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            placeholder={email}
            required
          />
        </label>
        <label>
          {fa ? "رمز عبور" : "Password"}
          <input
            type="password"
            disabled={!ready}
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
        </label>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button
          type="submit"
          className="secondary-button"
          disabled={!ready || busy || confirmation !== email || !password}
        >
          {busy
            ? fa
              ? "در حال حذف…"
              : "Deleting…"
            : fa
              ? "حذف دائمی حساب"
              : "Permanently delete account"}
        </button>
      </form>
    </section>
  );
}
