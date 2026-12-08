"use client";

import { useEffect, useState } from "react";
import { authClient } from "@/src/core/auth/client";
import { text, type Locale } from "@/src/i18n/text";

type Session = { id: string; token: string; createdAt: Date; userAgent?: string | null };

export function SessionManager({ locale }: { locale: Locale }) {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    void authClient.listSessions().then(({ data }) => { if (data) setSessions(data as Session[]); });
  }, []);
  async function revoke(token: string) {
    const result = await authClient.revokeSession({ token });
    if (result.error) setError(text[locale].authError);
    else setSessions((items) => items.filter((session) => session.token !== token));
  }
  return <section className="content-card glass-panel"><div className="section-heading"><div><span className="section-kicker">04 / {text[locale].settings}</span><h2>{text[locale].session}</h2></div></div>{error && <p className="form-error" role="alert">{error}</p>}{sessions.map((session) => <div className="list-row" key={session.id}><span className="row-main"><strong dir="auto">{session.userAgent || "Browser"}</strong><small>{new Date(session.createdAt).toLocaleDateString(locale === "fa" ? "fa-IR" : "en-US")}</small></span><button type="button" className="secondary-button" onClick={() => void revoke(session.token)}>{text[locale].revoke}</button></div>)}</section>;
}
