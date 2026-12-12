"use client";

import { useEffect } from "react";

type NumericMode = "numeric" | "decimal";

function modeFor(input: HTMLInputElement): NumericMode | null {
  if (input.inputMode === "numeric" || input.inputMode === "decimal") return input.inputMode;
  return input.type === "number" ? "numeric" : null;
}

export function sanitizeNumericInput(value: string, mode: NumericMode): string {
  const latin = value.replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x6f0))
    .replace(/٫/g, ".").replace(/٬/g, ",");
  if (mode === "numeric") return latin.replace(/[^0-9]/g, "");
  const sign = latin.startsWith("-") ? "-" : latin.startsWith("+") ? "+" : "";
  const allowed = latin.replace(/[+-]/g, "").replace(/[^0-9.,]/g, "");
  const dot = allowed.indexOf(".");
  return sign + (dot < 0 ? allowed : allowed.slice(0, dot + 1) + allowed.slice(dot + 1).replace(/\./g, ""));
}

export function NumericInputGuard() {
  useEffect(() => {
    const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    const lastValid = new WeakMap<HTMLInputElement, string>();
    const allowedChange = (mode: NumericMode, value: string) =>
      (mode === "numeric" ? /^[0-9۰-۹٠-٩]+$/ : /^[0-9۰-۹٠-٩.,٫٬+-]+$/).test(value);
    function clean(input: HTMLInputElement) {
      const mode = modeFor(input);
      if (!mode) return;
      const before = input.value;
      const after = sanitizeNumericInput(before, mode);
      if (before === after) return;
      let position: number | null = null;
      try { position = input.selectionStart; } catch { /* number inputs do not expose a selection */ }
      const nextPosition = position === null ? null : sanitizeNumericInput(before.slice(0, position), mode).length;
      nativeSetter?.call(input, after);
      if (nextPosition !== null) {
        try { input.setSelectionRange(nextPosition, nextPosition); } catch { /* number inputs do not expose a selection */ }
      }
    }
    function beforeInput(event: Event) {
      const input = event.target;
      if (!(input instanceof HTMLInputElement)) return;
      const mode = modeFor(input);
      const change = event as InputEvent;
      if (!mode || change.isComposing || !change.data || change.inputType === "insertFromPaste") return;
      if (!allowedChange(mode, change.data)) change.preventDefault();
    }
    function onKeyDown(event: KeyboardEvent) {
      const input = event.target;
      if (!(input instanceof HTMLInputElement) || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
      const mode = modeFor(input);
      if (mode && event.key.length === 1 && !allowedChange(mode, event.key)) event.preventDefault();
    }
    function onFocus(event: Event) {
      const input = event.target;
      if (input instanceof HTMLInputElement && modeFor(input)) lastValid.set(input, input.value);
    }
    function onInput(event: Event) {
      const input = event.target;
      if (!(input instanceof HTMLInputElement) || (event as InputEvent).isComposing) return;
      const change = event as InputEvent;
      if (input.type === "number" && input.value === "" && change.inputType?.startsWith("insert") && lastValid.get(input))
        nativeSetter?.call(input, lastValid.get(input));
      else clean(input);
      lastValid.set(input, input.value);
    }
    function onCompositionEnd(event: Event) {
      if (!(event.target instanceof HTMLInputElement)) return;
      const before = event.target.value;
      clean(event.target);
      if (before !== event.target.value) event.target.dispatchEvent(new Event("input", { bubbles: true }));
    }
    document.addEventListener("beforeinput", beforeInput, true);
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("focusin", onFocus, true);
    document.addEventListener("input", onInput, true);
    document.addEventListener("compositionend", onCompositionEnd, true);
    return () => {
      document.removeEventListener("beforeinput", beforeInput, true);
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("focusin", onFocus, true);
      document.removeEventListener("input", onInput, true);
      document.removeEventListener("compositionend", onCompositionEnd, true);
    };
  }, []);
  return null;
}
