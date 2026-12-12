"use client";

import { CircleCheck, CircleX, TriangleAlert, X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import type { Locale } from "@/src/i18n/text";
import { toastEventName, type ToastDetail } from "./toast";

type Item = ToastDetail & { closing?: boolean };
type Appearance = {
  style: CSSProperties;
  quality: string;
  reduceTransparency: boolean;
  reduceMotion: boolean;
};
const duration = { success: 4800, error: 7000, warning: 6500 };
const emptyAppearance: Appearance = {
  style: {},
  quality: "balanced",
  reduceTransparency: false,
  reduceMotion: false,
};

function currentAppearance(): Appearance {
  const shell = document.querySelector<HTMLElement>(".app-shell");
  if (!shell) return emptyAppearance;
  const computed = getComputedStyle(shell);
  const variables = [
    "--app-background",
    "--app-surface",
    "--app-text",
    "--app-muted",
    "--app-accent",
    "--app-border",
  ];
  const style = Object.fromEntries(
    variables.map((name) => [name, computed.getPropertyValue(name)]),
  ) as CSSProperties;
  return {
    style,
    quality: shell.dataset.quality ?? "balanced",
    reduceTransparency: shell.dataset.reduceTransparency === "true",
    reduceMotion: shell.dataset.reduceMotion === "true",
  };
}

export function ToastCenter({ locale }: { locale: Locale }) {
  const [items, setItems] = useState<Item[]>([]);
  const [appearance, setAppearance] = useState<Appearance>(emptyAppearance);
  const timers = useRef(new Map<number, number>());
  const exitTimers = useRef(new Map<number, number>());

  const dismiss = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer !== undefined) window.clearTimeout(timer);
    timers.current.delete(id);
    setItems((current) =>
      current.map((item) =>
        item.id === id ? { ...item, closing: true } : item,
      ),
    );
    if (exitTimers.current.has(id)) return;
    const exitTimer = window.setTimeout(() => {
      setItems((current) => current.filter((item) => item.id !== id));
      exitTimers.current.delete(id);
    }, 190);
    exitTimers.current.set(id, exitTimer);
  }, []);

  const schedule = useCallback(
    (id: number, ms: number) => {
      const previous = timers.current.get(id);
      if (previous !== undefined) window.clearTimeout(previous);
      timers.current.set(
        id,
        window.setTimeout(() => dismiss(id), ms),
      );
    },
    [dismiss],
  );

  useEffect(() => {
    const activeTimers = timers.current;
    const activeExitTimers = exitTimers.current;
    function received(event: Event) {
      const detail = (event as CustomEvent<ToastDetail>).detail;
      if (!detail?.message) return;
      const mobile = window.matchMedia("(max-width: 600px)").matches;
      if (mobile) {
        for (const timer of activeTimers.values()) window.clearTimeout(timer);
        activeTimers.clear();
      }
      setAppearance(currentAppearance());
      setItems((current) =>
        [
          ...current.filter(
            (item) =>
              item.kind !== detail.kind || item.message !== detail.message,
          ),
          detail,
        ].slice(mobile ? -1 : -3),
      );
      schedule(detail.id, duration[detail.kind]);
    }
    window.addEventListener(toastEventName, received);
    return () => {
      window.removeEventListener(toastEventName, received);
      for (const timer of activeTimers.values()) window.clearTimeout(timer);
      for (const timer of activeExitTimers.values()) window.clearTimeout(timer);
      activeTimers.clear();
      activeExitTimers.clear();
    };
  }, [schedule]);

  useEffect(() => {
    if (!items.length) return;
    const shell = document.querySelector<HTMLElement>(".app-shell");
    if (!shell) return;
    const observer = new MutationObserver(() =>
      setAppearance(currentAppearance()),
    );
    observer.observe(shell, {
      attributes: true,
      attributeFilter: [
        "style",
        "data-quality",
        "data-reduce-motion",
        "data-reduce-transparency",
      ],
    });
    return () => observer.disconnect();
  }, [items.length]);

  if (!items.length) return null;
  const title = {
    success: locale === "fa" ? "انجام شد" : "Done",
    error: locale === "fa" ? "خطا" : "Error",
    warning: locale === "fa" ? "توجه" : "Notice",
  };
  const icons = {
    success: CircleCheck,
    error: CircleX,
    warning: TriangleAlert,
  };
  return (
    <div
      className="toast-stack"
      style={appearance.style}
      data-quality={appearance.quality}
      data-reduce-transparency={appearance.reduceTransparency}
      data-reduce-motion={appearance.reduceMotion}
    >
      {items.map((item) => {
        const Icon = icons[item.kind];
        return (
          <div
            key={item.id}
            className="life-toast"
            data-kind={item.kind}
            data-closing={item.closing === true}
            role={item.kind === "success" ? "status" : "alert"}
            aria-atomic="true"
            onMouseEnter={() => {
              const timer = timers.current.get(item.id);
              if (timer !== undefined) window.clearTimeout(timer);
              timers.current.delete(item.id);
            }}
            onMouseLeave={() => {
              if (!item.closing) schedule(item.id, 3000);
            }}
            onFocusCapture={() => {
              const timer = timers.current.get(item.id);
              if (timer !== undefined) window.clearTimeout(timer);
              timers.current.delete(item.id);
            }}
            onBlurCapture={(event) => {
              if (
                !event.currentTarget.contains(event.relatedTarget) &&
                !item.closing
              )
                schedule(item.id, 3000);
            }}
          >
            <span className="life-toast-icon" aria-hidden="true">
              <Icon size={20} strokeWidth={2.2} />
            </span>
            <span className="life-toast-copy">
              <strong>{title[item.kind]}</strong>
              <span>{item.message}</span>
            </span>
            <button
              type="button"
              className="life-toast-close"
              onClick={() => dismiss(item.id)}
              aria-label={locale === "fa" ? "بستن پیام" : "Dismiss message"}
            >
              <X size={17} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
