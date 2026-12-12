"use client";

import { CalendarClock } from "lucide-react";
import { useEffect, useId, useRef, useState, type ChangeEvent, type InputHTMLAttributes } from "react";
import { localDate, validDateOnly } from "@/src/core/time/local-date";
import { ControlPopover } from "@/src/components/ui/ControlPopover";
import { GlassDateInput, GlassTimeInput, normalizeTemporalDigits } from "@/src/components/ui/GlassTemporalInput";
import { useHydrated } from "@/src/components/ui/useHydrated";

type Props = InputHTMLAttributes<HTMLInputElement>;
const dateTimePattern = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/;

export function GlassDateTimeInput({ value, defaultValue, onChange, onBlur, className = "", disabled,
  min, max, ...props }: Props) {
  const seed = String(defaultValue ?? "");
  const [localState, setLocalState] = useState({ seed, current: seed });
  const currentValue = String(value ?? (seed === localState.seed ? localState.current : seed));
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dateId = useId();
  const timeId = useId();
  const hydrated = useHydrated();
  const fa = hydrated && document.documentElement.lang === "fa";
  const match = dateTimePattern.exec(currentValue);
  const date = match && validDateOnly(match[1]) ? match[1] : "";
  const time = match ? currentValue.slice(11, 16) : "";
  const seconds = match && currentValue.length > 16 ? currentValue.slice(16) : "";
  useEffect(() => {
    const form = inputRef.current?.form;
    if (!form) return;
    const reset = () => requestAnimationFrame(() => {
      if (inputRef.current) setLocalState({ seed, current: inputRef.current.value });
    });
    form.addEventListener("reset", reset);
    return () => form.removeEventListener("reset", reset);
  }, [seed]);
  function update(next: string) {
    const input = inputRef.current;
    if (!input) return;
    input.value = next;
    input.setCustomValidity("");
    setLocalState({ seed, current: next });
    onChange?.({ target: input, currentTarget: input } as ChangeEvent<HTMLInputElement>);
    input.dispatchEvent(new Event("glass-field-change", { bubbles: true }));
  }
  function validate(input: HTMLInputElement) {
    const raw = input.value;
    const matched = dateTimePattern.exec(raw);
    const valid = !raw || (!!matched && validDateOnly(matched[1]) &&
      (typeof min !== "string" || raw >= min) && (typeof max !== "string" || raw <= max));
    input.setCustomValidity(valid ? "" : fa
      ? "تاریخ و ساعت معتبر را به صورت YYYY-MM-DDTHH:MM وارد کنید."
      : "Enter a valid local date and time as YYYY-MM-DDTHH:MM.");
  }
  return <div className={`glass-temporal ${className}`}>
    <input {...props} ref={inputRef} type="text" inputMode="none" autoComplete="off"
      pattern="[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?"
      placeholder="YYYY-MM-DDTHH:MM" className="glass-temporal-input" value={currentValue} disabled={disabled}
      onClick={() => setOpen(true)} onChange={(event) => {
        const next = normalizeTemporalDigits(event.target.value);
        if (next !== event.target.value) event.target.value = next;
        event.target.setCustomValidity("");
        setLocalState({ seed, current: next });
        setOpen(false);
        onChange?.(event);
      }} onBlur={(event) => { validate(event.target); onBlur?.(event); }} />
    <button ref={triggerRef} type="button" className="glass-temporal-trigger" disabled={disabled}
      aria-label={fa ? "انتخاب تاریخ و ساعت" : "Choose date and time"}
      aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
      <CalendarClock size={18} />
    </button>
    {open && <ControlPopover anchor={triggerRef} onClose={() => setOpen(false)} className="glass-datetime-popover">
      <div role="dialog" aria-label={fa ? "انتخاب تاریخ و ساعت" : "Choose date and time"}>
        <div className="glass-picker-heading"><strong>{fa ? "تاریخ و ساعت" : "Date and time"}</strong></div>
        <div className="glass-datetime-fields">
          <div><label htmlFor={dateId}>{fa ? "تاریخ" : "Date"}</label>
            <GlassDateInput id={dateId} value={date} onChange={(event) => {
              update(`${event.target.value}T${time || "09:00"}${seconds}`);
            }} /></div>
          <div><label htmlFor={timeId}>{fa ? "ساعت" : "Time"}</label>
            <GlassTimeInput id={timeId} value={time} onChange={(event) => {
              update(`${date || localDate(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone)}T${event.target.value}${seconds}`);
            }} /></div>
        </div>
        <div className="glass-picker-footer"><button type="button" onClick={() => setOpen(false)}>
          {fa ? "تأیید" : "Done"}</button></div>
      </div>
    </ControlPopover>}
  </div>;
}
