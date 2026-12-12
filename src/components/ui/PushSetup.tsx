"use client";

import { toast, toastFetch } from "@/src/components/ui/toast";

import { useEffect, useState } from "react";
import type { Locale } from "@/src/i18n/text";

type Preferences = {
  quietStart: string | null;
  quietEnd: string | null;
  hideSensitive: boolean;
  inAppEnabled: boolean;
  pushEnabled: boolean;
  channels: { reminders: boolean; goals: boolean; finance: boolean; market: boolean; automation: boolean };
};
const ownerKey = "lifeos-push-owner";

function applicationKey(value: string): ArrayBuffer {
  const padded =
    value.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - (value.length % 4)) % 4);
  const raw = atob(padded);
  const bytes = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index++)
    bytes[index] = raw.charCodeAt(index);
  return bytes.buffer;
}

export async function disconnectPushBrowser(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration("/sw.js");
  const subscription = await registration?.pushManager.getSubscription();
  if (subscription) {
    await toastFetch("/api/push/subscriptions", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint: subscription.endpoint }),
    }).catch(() => undefined);
    await subscription.unsubscribe();
  }
  localStorage.removeItem(ownerKey);
}

export function PushSetup({
  locale,
  ownerId,
  preferences,
  onPreferences,
}: {
  locale: Locale;
  ownerId: string;
  preferences: Preferences;
  onPreferences: (value: Preferences) => void;
}) {
  const fa = locale === "fa";
  const [available, setAvailable] = useState(false);
  const [ready, setReady] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    void (async () => {
      const capable =
        typeof window !== "undefined" &&
        "serviceWorker" in navigator &&
        "PushManager" in window &&
        "Notification" in window &&
        window.isSecureContext;
      if (!capable) {
        if (active) setReady(true);
        return;
      }
      const response = await toastFetch("/api/push/config").catch(() => null);
      const config = response?.ok
        ? ((await response.json()) as { available: boolean })
        : null;
      const registration =
        await navigator.serviceWorker.getRegistration("/sw.js");
      const current = await registration?.pushManager.getSubscription();
      if (current && localStorage.getItem(ownerKey) !== ownerId) {
        await current.unsubscribe();
        localStorage.removeItem(ownerKey);
      }
      if (active) {
        setAvailable(Boolean(config?.available));
        setSubscribed(
          Boolean(current && localStorage.getItem(ownerKey) === ownerId),
        );
        setReady(true);
      }
    })().catch(() => {
      if (active) setReady(true);
    });
    return () => {
      active = false;
    };
  }, [ownerId]);

  async function connect() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (Notification.permission === "denied")
        throw new Error("PERMISSION_DENIED");
      const permission = await Notification.requestPermission();
      if (permission !== "granted") throw new Error("PERMISSION_DENIED");
      const configResponse = await toastFetch("/api/push/config");
      if (!configResponse.ok) throw new Error("CONFIG_UNAVAILABLE");
      const config = (await configResponse.json()) as {
        publicKey: string | null;
      };
      if (!config.publicKey) throw new Error("CONFIG_UNAVAILABLE");
      const registration = await navigator.serviceWorker.register("/sw.js");
      const current = await registration.pushManager.getSubscription();
      const subscription =
        current ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: applicationKey(config.publicKey),
        }));
      const response = await toastFetch("/api/push/subscriptions", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(subscription.toJSON()),
      });
      if (!response.ok) throw new Error("SAVE_FAILED");
      localStorage.setItem(ownerKey, ownerId);
      const prefsResponse = await toastFetch("/api/notifications/preferences", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          quietStart: preferences.quietStart,
          quietEnd: preferences.quietEnd,
          hideSensitive: preferences.hideSensitive,
          inAppEnabled: true,
          pushEnabled: true,
          channels: preferences.channels,
        }),
      });
      if (!prefsResponse.ok) throw new Error("SAVE_FAILED");
      onPreferences(await prefsResponse.json());
      setSubscribed(true);
      toast.success(fa ? "اعلان مرورگر روی این دستگاه فعال شد." : "Browser push is active on this device.");
      setNotice(
        fa
          ? "اعلان مرورگر برای این دستگاه فعال شد."
          : "Browser push is active on this device.",
      );
    } catch (reason) {
      if (reason instanceof Error && reason.message === "PERMISSION_DENIED")
        toast.warning(fa ? "اجازهٔ اعلان مرورگر داده نشد." : "Browser notification permission was denied.");
      else toast.error(fa ? "اعلان مرورگر فعال نشد." : "Could not enable browser push.");
      setError(
        reason instanceof Error && reason.message === "PERMISSION_DENIED"
          ? fa
            ? "اجازهٔ اعلان در مرورگر داده نشد."
            : "Browser notification permission was denied."
          : fa
            ? "فعال‌سازی اعلان مرورگر انجام نشد. دوباره تلاش کنید."
            : "Could not enable browser push. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await disconnectPushBrowser();
      setSubscribed(false);
      toast.success(fa ? "اعلان مرورگر روی این دستگاه خاموش شد." : "Browser push is off on this device.");
      setNotice(
        fa
          ? "اعلان مرورگر برای این دستگاه غیرفعال شد."
          : "Browser push is off on this device.",
      );
    } catch {
      toast.error(fa ? "خاموش‌کردن اعلان مرورگر انجام نشد." : "Could not turn off browser push.");
      setError(
        fa
          ? "حذف اشتراک اعلان انجام نشد."
          : "Could not remove the push subscription.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="module-form">
      <h3>{fa ? "اعلان مرورگر" : "Browser push"}</h3>
      {!ready ? (
        <p role="status">{fa ? "در حال بررسی مرورگر…" : "Checking browser…"}</p>
      ) : !available ? (
        <p className="empty-message">
          {fa
            ? "Push در این مرورگر یا روی این سرور در دسترس نیست؛ اعلان‌های داخل برنامه فعال‌اند."
            : "Push is unavailable in this browser or on this server. In-app notifications still work."}
        </p>
      ) : (
        <>
          <p>
            {subscribed
              ? fa
                ? "این دستگاه عضو اعلان‌هاست."
                : "This device is subscribed."
              : fa
                ? "برای دریافت اعلان روی این دستگاه، اجازهٔ مرورگر را بدهید."
                : "Allow browser notifications on this device."}
          </p>
          <button
            type="button"
            className="secondary-button"
            disabled={busy}
            onClick={() => void (subscribed ? disconnect() : connect())}
          >
            {subscribed
              ? fa
                ? "قطع اشتراک این دستگاه"
                : "Unsubscribe this device"
              : fa
                ? "فعال‌سازی Push"
                : "Enable push"}
          </button>
        </>
      )}
      {notice && <p role="status">{notice}</p>}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
    </div>
  );
}
