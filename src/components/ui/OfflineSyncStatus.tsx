"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { Locale } from "@/src/i18n/text";
import type { OfflineMutation } from "@/src/pwa/offline-db";
import { copyQueuedNote, discardQueuedNote, queuedNotes, retryQueuedNote, syncNotes } from "@/src/pwa/note-sync";

export function OfflineSyncStatus({ ownerId, locale }: { ownerId: string; locale: Locale }) {
  const fa = locale === "fa";
  const router = useRouter();
  const [items, setItems] = useState<OfflineMutation[]>([]);
  const [online, setOnline] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    let checkId = 0;
    const refresh = () => { void queuedNotes(ownerId).then((value) => { if (active) setItems(value); }).catch(() => undefined); };
    const reconnect = () => {
      const current = ++checkId;
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 5000);
      void fetch("/api/connectivity", { cache: "no-store", signal: controller.signal })
        .then((response) => {
          if (!active || current !== checkId) return;
          setOnline(response.ok);
          if (response.ok) void syncNotes(ownerId).then(refresh).catch(refresh);
        })
        .catch(() => { if (active && current === checkId) setOnline(false); })
        .finally(() => window.clearTimeout(timeout));
    };
    refresh();
    reconnect();
    window.addEventListener("online", reconnect);
    window.addEventListener("offline", reconnect);
    window.addEventListener("lifeos-offline-sync", refresh);
    const interval = window.setInterval(reconnect, 30000);
    return () => { active = false; window.clearInterval(interval); window.removeEventListener("online", reconnect);
      window.removeEventListener("offline", reconnect); window.removeEventListener("lifeos-offline-sync", refresh); };
  }, [ownerId]);
  if (!items.length && online) return null;
  const conflicts = items.filter((item) => item.status === "conflict");
  const failed = items.filter((item) => item.status === "failed");
  async function saveCopy(entityId: string) {
    setError("");
    try { router.push(`/${locale}/notes/${await copyQueuedNote(ownerId, entityId)}`); }
    catch { setError(fa ? "ذخیرهٔ نسخهٔ جدا انجام نشد." : "Could not save a separate copy."); }
  }
  return <section className="offline-sync-banner glass-panel" role="status" aria-live="polite">
    <strong>{online ? (fa ? `${items.length} تغییر در انتظار همگام‌سازی` : `${items.length} changes awaiting sync`) :
      (fa ? "آفلاین هستید" : "You are offline")}</strong>
    {items.length > 0 && <p>{fa ? "تغییرات یادداشت‌های این حساب روی همین دستگاه نگه داشته می‌شوند." : "Note changes for this account are kept on this device."}</p>}
    {items.length > 0 && online && <button type="button" className="secondary-button" onClick={() => void syncNotes(ownerId)}>
      {fa ? "همگام‌سازی دوباره" : "Retry sync"}</button>}
    {conflicts.map((item) => <div className="module-actions" key={item.operationId}>
      <Link href={`/${locale}/notes/${item.entityId}`}>{fa ? "تعارض یادداشت" : "Note conflict"}</Link>
      <button type="button" className="secondary-button" onClick={() => void saveCopy(item.entityId)}>{fa ? "نگه‌داشتن نسخهٔ جدا" : "Save separate copy"}</button>
      <button type="button" className="secondary-button" onClick={() => void discardQueuedNote(ownerId, item.entityId).then(() => router.refresh())}>
        {fa ? "پذیرش نسخهٔ سرور" : "Use server version"}</button>
    </div>)}
    {failed.map((item) => <button key={item.operationId} type="button" className="secondary-button"
      onClick={() => void retryQueuedNote(ownerId, item.operationId)}>{fa ? "تلاش دوبارهٔ یادداشت" : "Retry note"}</button>)}
    {error && <p className="form-error" role="alert">{error}</p>}
  </section>;
}
