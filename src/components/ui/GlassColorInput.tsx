"use client";

import { Check, Palette } from "lucide-react";
import { useRef, useState } from "react";
import { ControlPopover } from "@/src/components/ui/ControlPopover";
import { useHydrated } from "@/src/components/ui/useHydrated";

const swatches = [
  "#090c13", "#171b27", "#f6f7fb", "#8ea8ff", "#80baff", "#b59bff",
  "#70d9ec", "#7ce4ae", "#c5d0e9", "#f2a4c7", "#f3bb84", "#ffc0dc",
  "#294f7d", "#385b4c", "#734c76", "#7d4a3c", "#d2dee9", "#fff5eb",
];
const validHex = /^#[0-9a-f]{6}$/i;

export function GlassColorInput({ value, onChange, label, disabled }: {
  value: string; onChange: (value: string) => void; label: string; disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const hydrated = useHydrated();
  const fa = hydrated && document.documentElement.lang === "fa";
  function choose(next: string) {
    setDraft(next);
    onChange(next);
    setOpen(false);
    triggerRef.current?.focus();
  }
  return <>
    <button ref={triggerRef} type="button" className="glass-color-trigger" disabled={disabled}
      aria-label={label} aria-haspopup="dialog" aria-expanded={open} onClick={() => {
        setDraft(value);
        setOpen(true);
      }}>
      <span style={{ background: value }} /><Palette size={15} aria-hidden="true" />
    </button>
    {open && <ControlPopover anchor={triggerRef} onClose={() => setOpen(false)} className="glass-color-popover">
      <div role="dialog" aria-label={label}>
        <div className="glass-picker-heading"><strong>{label}</strong></div>
        <div className="glass-color-swatches">
          {swatches.map((color) => <button key={color} type="button" style={{ background: color }}
            aria-label={color} aria-pressed={value.toLowerCase() === color.toLowerCase()}
            onClick={() => choose(color)}>{value.toLowerCase() === color.toLowerCase() && <Check size={16} />}</button>)}
        </div>
        <label className="glass-color-hex-label" htmlFor="glass-color-hex">
          {fa ? "کد رنگ دلخواه" : "Custom hex color"}</label>
        <div className="glass-color-hex-row">
          <input id="glass-color-hex" type="text" inputMode="text" dir="ltr" maxLength={7}
            value={draft} aria-invalid={!validHex.test(draft)}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter" && validHex.test(draft)) {
              event.preventDefault();
              choose(draft);
            } }} />
          <button type="button" className="primary-button" disabled={!validHex.test(draft)}
            onClick={() => choose(draft)}>{fa ? "اعمال" : "Apply"}</button>
        </div>
        {!validHex.test(draft) && <p className="field-error" role="alert">
          {fa ? "کد رنگ باید شش رقم هگزادسیمال داشته باشد؛ مانند #8ea8ff." :
            "Use a six digit hex color, such as #8ea8ff."}</p>}
      </div>
    </ControlPopover>}
  </>;
}
