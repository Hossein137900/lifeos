"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

export function ControlPopover({ anchor, onClose, children, className = "" }: {
  anchor: RefObject<HTMLElement | null>;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}) {
  const [position, setPosition] = useState<{ left: number; top: number; width: number } | null>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = anchor.current;
    if (!node) return;
    const place = () => {
      const rect = node.getBoundingClientRect();
      if (window.innerWidth <= 640) {
        setPosition({ left: 0, top: 0, width: 0 });
        return;
      }
      const width = Math.min(Math.max(rect.width, 240), window.innerWidth - 24);
      const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
      const roomBelow = window.innerHeight - rect.bottom;
      const top = roomBelow >= 310 || roomBelow >= rect.top
        ? rect.bottom + 8 : Math.max(12, rect.top - 320);
      setPosition({ left, top, width });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [anchor]);
  useLayoutEffect(() => {
    if (!position || window.innerWidth <= 640 || !popupRef.current) return;
    const overflow = popupRef.current.getBoundingClientRect().bottom - window.innerHeight + 12;
    if (overflow > 0.5) setPosition((current) => {
      if (!current) return current;
      const top = Math.max(12, current.top - overflow);
      return top < current.top - 0.5 ? { ...current, top } : current;
    });
  }, [position]);
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);
  if (!position || typeof document === "undefined") return null;
  const shell = anchor.current?.closest<HTMLElement>(".app-shell, .auth-shell");
  const computed = window.getComputedStyle(anchor.current || document.body);
  const tokens: Record<string, string> = {};
  for (const key of ["--app-background", "--app-surface", "--app-text", "--app-muted", "--app-accent",
    "--app-border", "--glass-edge", "--glass-ease", "--danger"])
    tokens[key] = computed.getPropertyValue(key);
  return createPortal(<div className="glass-popover-layer" style={tokens as CSSProperties}
    data-quality={shell?.dataset.quality} data-reduce-transparency={shell?.dataset.reduceTransparency}
    data-reduce-motion={shell?.dataset.reduceMotion} onPointerDown={(event) => {
    if (event.target === event.currentTarget) onClose();
  }}>
    <div ref={popupRef} className={`glass-popover ${className}`} style={window.innerWidth <= 640 ? undefined : {
      left: position.left, top: position.top, width: position.width,
    }} onPointerDown={(event) => event.stopPropagation()}>
      {children}
    </div>
  </div>, document.body);
}
