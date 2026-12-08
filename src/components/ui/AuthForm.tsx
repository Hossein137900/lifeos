"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, LockKeyhole, Mail, Sparkles } from "lucide-react";
import { authClient } from "@/src/core/auth/client";
import { text, type Locale } from "@/src/i18n/text";

type Mode = "login" | "register" | "forgot" | "reset";

export function AuthForm({
  locale,
  mode,
  token,
}: {
  locale: Locale;
  mode: Mode;
  token?: string;
}) {
  const t = text[locale];
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const title =
    mode === "login"
      ? t.login
      : mode === "register"
        ? t.register
        : mode === "forgot"
          ? t.recovery
          : t.reset;
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") || "");
    const password = String(data.get("password") || "");
    try {
      if (mode === "login") {
        const result = await authClient.signIn.email({ email, password });
        if (result.error) throw new Error(result.error.code || "AUTH_ERROR");
        document.cookie = `lifeos_locale=${locale}; Path=/; Max-Age=31536000; SameSite=Lax`;
        router.push(`/${locale}`);
        router.refresh();
        return;
      }
      if (mode === "register") {
        const result = await authClient.signUp.email({
          name: String(data.get("name") || ""),
          email,
          password,
          callbackURL: `${window.location.origin}/${locale}/login`,
        });
        if (result.error) throw new Error(result.error.code || "AUTH_ERROR");
        setMessage(t.verifySent);
        return;
      }
      if (mode === "forgot") {
        const result = await authClient.requestPasswordReset({
          email,
          redirectTo: `${window.location.origin}/${locale}/reset-password`,
        });
        if (result.error) throw new Error(result.error.code || "AUTH_ERROR");
        setMessage(t.linkSent);
        return;
      }
      if (!token) throw new Error("INVALID_TOKEN");
      const result = await authClient.resetPassword({
        newPassword: password,
        token,
      });
      if (result.error) throw new Error(result.error.code || "AUTH_ERROR");
      router.push(`/${locale}/login`);
    } catch (reason) {
      setError(
        reason instanceof Error && reason.message === "EMAIL_NOT_CONFIGURED"
          ? t.emailUnavailable
          : t.authError,
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="auth-card glass-panel">
      <span className="auth-symbol">
        <Sparkles size={24} />
      </span>
      <span className="section-kicker">LIFEOS / {t.tagline}</span>
      <h1>{title}</h1>
      <p className="auth-lead">{t.welcomeSub}</p>
      <form onSubmit={submit}>
        {mode === "register" && (
          <>
            <label className="field-label" htmlFor="auth-name">
              {t.name}
            </label>
            <input
              id="auth-name"
              type="text"
              name="name"
              required
              minLength={2}
              maxLength={80}
              autoComplete="name"
            />
          </>
        )}
        {mode !== "reset" && (
          <>
            <label className="field-label" htmlFor="auth-email">
              {t.email}
            </label>
            <div className="auth-input">
              <Mail size={18} />
              <input
                id="auth-email"
                type="email"
                name="email"
                required
                autoComplete="email"
                dir="ltr"
              />
            </div>
          </>
        )}
        {mode !== "forgot" && (
          <>
            <label className="field-label" htmlFor="auth-password">
              {t.password}
            </label>
            <div className="auth-input">
              <LockKeyhole size={18} />
              <input
                id="auth-password"
                type="password"
                name="password"
                required
                minLength={8}
                autoComplete={
                  mode === "login" ? "current-password" : "new-password"
                }
                dir="ltr"
              />
            </div>
          </>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {message && (
          <p className="form-success" role="status">
            {message}
          </p>
        )}
        <button
          disabled={busy}
          className="primary-button full-button"
          type="submit"
        >
          {busy ? t.saving : mode === "forgot" ? t.sendLink : title}
          <ArrowRight size={18} />
        </button>
      </form>
      <div className="auth-links">
        {mode !== "login" && <Link href={`/${locale}/login`}>{t.login}</Link>}
        {mode !== "register" && (
          <Link href={`/${locale}/register`}>{t.register}</Link>
        )}
        {mode === "login" && (
          <Link href={`/${locale}/forgot-password`}>{t.forgot}</Link>
        )}
      </div>
    </div>
  );
}
