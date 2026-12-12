"use client";

import { useEffect, useState } from "react";
import type { Locale } from "@/src/i18n/text";

type LaunchPhase = "opening" | "closing" | "closed";

const readySelector = ".app-shell #main > *, .auth-main > *";

export function PwaLaunchOverlay({ locale }: { locale: Locale }) {
  const [phase, setPhase] = useState<LaunchPhase>("opening");
  const [appleStandalone, setAppleStandalone] = useState(false);

  useEffect(() => {
    const installed = window.matchMedia("(display-mode: standalone)").matches ||
      window.matchMedia("(display-mode: fullscreen)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (!installed || window.innerWidth > 1024) {
      const frame = requestAnimationFrame(() => setPhase("closed"));
      return () => cancelAnimationFrame(frame);
    }

    const appleFrame = requestAnimationFrame(() =>
      setAppleStandalone((navigator as Navigator & { standalone?: boolean }).standalone === true));
    const startedAt = performance.now();
    let closing = false;
    let closeTimer: ReturnType<typeof setTimeout> | undefined;
    const close = () => {
      if (closing) return;
      closing = true;
      observer.disconnect();
      setPhase("closing");
      closeTimer = setTimeout(() => setPhase("closed"), 360);
    };
    const checkReady = () => {
      if (performance.now() - startedAt >= 1000 && document.querySelector(readySelector)) close();
    };
    const observer = new MutationObserver(checkReady);
    observer.observe(document.body, { childList: true, subtree: true });
    const minimum = setTimeout(checkReady, 1000);
    const maximum = setTimeout(close, 8000);
    return () => {
      cancelAnimationFrame(appleFrame);
      observer.disconnect();
      clearTimeout(minimum);
      clearTimeout(maximum);
      if (closeTimer) clearTimeout(closeTimer);
    };
  }, []);

  if (phase === "closed") return null;
  const fa = locale === "fa";
  return <div className="pwa-launch-screen" data-phase={phase}
    data-apple-standalone={appleStandalone ? "true" : "false"}
    role="status" aria-live="polite" aria-label={fa ? "در حال آماده‌سازی LifeOS" : "Preparing LifeOS"}>
    <div className="pwa-launch-glow" aria-hidden="true" />
    <div className="pwa-launch-inner">
      <div className="pwa-launch-orbit" aria-hidden="true">
        <span className="pwa-launch-ring pwa-launch-ring-outer" />
        <span className="pwa-launch-ring pwa-launch-ring-inner" />
        <span className="pwa-launch-orb pwa-launch-orb-one" />
        <span className="pwa-launch-orb pwa-launch-orb-two" />
        <span className="pwa-launch-mark">
          <svg viewBox="0 0 128 128" fill="none" focusable="false">
            <path d="M64 17c5 28 19 42 47 47-28 5-42 19-47 47-5-28-19-42-47-47 28-5 42-19 47-47Z"
              fill="currentColor" />
            <circle cx="64" cy="64" r="11" fill="#161c33" />
          </svg>
        </span>
      </div>
      <div className="pwa-launch-copy">
        <span className="pwa-launch-kicker" dir={fa ? "rtl" : "ltr"}>{fa ? "فضای تو · ریتم تو" : "YOUR SPACE · YOUR PACE"}</span>
        <strong>LifeOS</strong>
        <p>{fa ? "روزت داره آماده می‌شه…" : "Getting your day ready…"}</p>
      </div>
      <div className="pwa-launch-progress" aria-hidden="true"><span /></div>
      <span className="pwa-launch-caption">{fa ? "یک لحظه تا خانهٔ شما" : "A moment away from home"}</span>
    </div>
  </div>;
}
