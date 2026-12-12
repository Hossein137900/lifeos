"use client";

import { CalendarDays, ChevronLeft, ChevronRight, Clock3 } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type InputHTMLAttributes } from "react";
import { calendarGridDates, shiftCalendarDate } from "@/src/modules/calendar/calendar-grid";
import { localDate, validDateOnly } from "@/src/core/time/local-date";
import { ControlPopover } from "@/src/components/ui/ControlPopover";
import { useHydrated } from "@/src/components/ui/useHydrated";

type Props = InputHTMLAttributes<HTMLInputElement>;
type Kind = "date" | "time";
const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
const faDigits = new Intl.NumberFormat("fa-IR", { useGrouping: false });
const enDigits = new Intl.NumberFormat("en-US", { useGrouping: false });
const faMonth = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { timeZone: "UTC", month: "long", year: "numeric" });
const enMonth = new Intl.DateTimeFormat("en-US-u-ca-gregory", { timeZone: "UTC", month: "long", year: "numeric" });
const faDay = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { timeZone: "UTC", day: "numeric" });
const enDay = new Intl.DateTimeFormat("en-US-u-ca-gregory", { timeZone: "UTC", day: "numeric" });

export function normalizeTemporalDigits(value: string) {
  return value.replace(/[۰-۹٠-٩]/g, (digit) => {
    const code = digit.charCodeAt(0);
    return String(code >= 0x6f0 ? code - 0x6f0 : code - 0x660);
  });
}

function todayHere() {
  return localDate(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone);
}

function TemporalInput({ kind, value, defaultValue, onChange, onBlur, className = "", disabled,
  min, max, ...props }: Props & { kind: Kind }) {
  const seed = String(defaultValue ?? "");
  const [localState, setLocalState] = useState({ seed, current: seed });
  const currentValue = String(value ?? (seed === localState.seed ? localState.current : seed));
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(() => validDateOnly(String(value ?? defaultValue ?? ""))
    ? String(value ?? defaultValue) : todayHere());
  const [hour, setHour] = useState(9);
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const hydrated = useHydrated();
  const fa = hydrated && document.documentElement.lang === "fa";
  const digits = fa ? faDigits : enDigits;
  const grid = useMemo(() => kind === "date" && open ? calendarGridDates(cursor, fa ? "fa" : "en") : null,
    [kind, open, cursor, fa]);
  const monthTitle = open && kind === "date" ? (fa ? faMonth : enMonth)
    .format(new Date(`${cursor}T12:00:00Z`)) : "";
  useEffect(() => {
    const form = inputRef.current?.form;
    if (!form) return;
    const reset = () => requestAnimationFrame(() => {
      if (inputRef.current) setLocalState({ seed, current: inputRef.current.value });
    });
    form.addEventListener("reset", reset);
    return () => form.removeEventListener("reset", reset);
  }, [seed]);
  function show() {
    if (disabled) return;
    if (kind === "date") setCursor(validDateOnly(currentValue) ? currentValue : todayHere());
    else setHour(timePattern.test(currentValue) ? Number(currentValue.slice(0, 2)) : 9);
    setOpen(true);
  }
  function update(next: string, close = true) {
    const input = inputRef.current;
    if (!input) return;
    input.value = next;
    input.setCustomValidity("");
    setLocalState({ seed, current: next });
    onChange?.({ target: input, currentTarget: input } as ChangeEvent<HTMLInputElement>);
    input.dispatchEvent(new Event("glass-field-change", { bubbles: true }));
    if (close) {
      setOpen(false);
      triggerRef.current?.focus();
    }
  }
  function validate(input: HTMLInputElement) {
    const text = input.value;
    const valid = !text || (kind === "date" ? validDateOnly(text) : timePattern.test(text));
    const within = !text || ((typeof min !== "string" || text >= min) &&
      (typeof max !== "string" || text <= max));
    input.setCustomValidity(valid && within ? "" : fa
      ? kind === "date" ? "تاریخ معتبر را به صورت YYYY-MM-DD وارد کنید." : "ساعت معتبر را به صورت HH:MM وارد کنید."
      : kind === "date" ? "Enter a valid date as YYYY-MM-DD." : "Enter a valid time as HH:MM.");
  }
  return <div className={`glass-temporal ${className}`}>
    <input {...props} ref={inputRef} type="text" inputMode="none" autoComplete="off"
      pattern={kind === "date" ? "[0-9]{4}-[0-9]{2}-[0-9]{2}" : "([01][0-9]|2[0-3]):[0-5][0-9]"}
      placeholder={kind === "date" ? "YYYY-MM-DD" : "HH:MM"}
      className="glass-temporal-input" value={currentValue} disabled={disabled}
      onClick={show} onChange={(event) => {
        const next = normalizeTemporalDigits(event.target.value);
        if (next !== event.target.value) event.target.value = next;
        event.target.setCustomValidity("");
        setLocalState({ seed, current: next });
        setOpen(false);
        onChange?.(event);
      }} onBlur={(event) => { validate(event.target); onBlur?.(event); }} />
    <button ref={triggerRef} type="button" className="glass-temporal-trigger" disabled={disabled}
      aria-label={fa ? kind === "date" ? "انتخاب تاریخ" : "انتخاب ساعت" :
        kind === "date" ? "Choose date" : "Choose time"}
      aria-haspopup="dialog" aria-expanded={open} onClick={show}>
      {kind === "date" ? <CalendarDays size={18} /> : <Clock3 size={18} />}
    </button>
    {open && <ControlPopover anchor={triggerRef} onClose={() => setOpen(false)}
      className={`glass-${kind}-popover`}>
      {kind === "date" && grid ? <div role="dialog" aria-label={fa ? "انتخاب تاریخ" : "Choose date"}>
        <div className="glass-picker-heading">
          <button type="button" aria-label={fa ? "ماه قبل" : "Previous month"}
            onClick={() => setCursor((date) => shiftCalendarDate(date, "month", -1, fa ? "fa" : "en"))}>
            {fa ? <ChevronRight size={19} /> : <ChevronLeft size={19} />}
          </button>
          <strong>{monthTitle}</strong>
          <button type="button" aria-label={fa ? "ماه بعد" : "Next month"}
            onClick={() => setCursor((date) => shiftCalendarDate(date, "month", 1, fa ? "fa" : "en"))}>
            {fa ? <ChevronLeft size={19} /> : <ChevronRight size={19} />}
          </button>
        </div>
        <div className="glass-picker-grid" dir={fa ? "rtl" : "ltr"}>
          {(fa ? ["ش", "ی", "د", "س", "چ", "پ", "ج"] : ["S", "M", "T", "W", "T", "F", "S"])
            .map((day, index) => <span key={index} className="glass-picker-weekday">{day}</span>)}
          {grid.dates.map((date) => {
            const dayNumber = (fa ? faDay : enDay).format(new Date(`${date}T12:00:00Z`));
            const outside = date < grid.month.from || date > grid.month.through;
            return <button type="button" key={date} data-date={date} data-outside={outside || undefined}
              aria-label={date} aria-pressed={date === currentValue} disabled={
                (typeof min === "string" && date < min) || (typeof max === "string" && date > max)}
              onClick={() => update(date)}>{dayNumber}</button>;
          })}
        </div>
        <div className="glass-picker-footer"><button type="button" onClick={() => update(todayHere())}>
          {fa ? "امروز" : "Today"}</button></div>
      </div> : <div role="dialog" aria-label={fa ? "انتخاب ساعت" : "Choose time"}>
        <div className="glass-picker-heading"><strong>{fa ? "انتخاب ساعت" : "Choose time"}</strong></div>
        <div className="glass-time-columns" dir="ltr">
          <div className="glass-time-column" role="group" aria-label={fa ? "ساعت" : "Hour"}>
            {Array.from({ length: 24 }, (_, index) => <button type="button" key={index}
              aria-pressed={hour === index} onClick={() => {
                setHour(index); update(`${String(index).padStart(2, "0")}:${timePattern.test(currentValue)
                  ? currentValue.slice(3) : "00"}`, false);
              }}>{digits.format(index).padStart(2, fa ? "۰" : "0")}</button>)}
          </div>
          <div className="glass-time-column" role="group" aria-label={fa ? "دقیقه" : "Minute"}>
            {Array.from({ length: 60 }, (_, minute) => minute).map((minute) => <button type="button" key={minute}
              aria-pressed={timePattern.test(currentValue) && Number(currentValue.slice(3)) === minute}
              onClick={() => update(`${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`)}>
              {digits.format(minute).padStart(2, fa ? "۰" : "0")}</button>)}
          </div>
        </div>
        <div className="glass-picker-footer"><span>{fa ? "ساعت / دقیقه" : "Hour / minute"}</span></div>
      </div>}
    </ControlPopover>}
  </div>;
}

export function GlassDateInput(props: Props) { return <TemporalInput {...props} kind="date" />; }
export function GlassTimeInput(props: Props) { return <TemporalInput {...props} kind="time" />; }
