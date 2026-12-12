"use client";

import { Check, ChevronDown } from "lucide-react";
import { Children, Fragment, isValidElement, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore,
  type ChangeEvent, type ReactNode, type SelectHTMLAttributes } from "react";
import { ControlPopover } from "@/src/components/ui/ControlPopover";

type Choice = { value: string; label: string; disabled: boolean; group?: string };
type Props = Omit<SelectHTMLAttributes<HTMLSelectElement>, "multiple" | "size"> & { children: ReactNode };
const subscribe = () => () => {};

function labelOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(labelOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return labelOf(node.props.children);
  return "";
}

function readChoices(nodes: ReactNode, group?: string): Choice[] {
  const result: Choice[] = [];
  Children.forEach(nodes, (node) => {
    if (!isValidElement<{ value?: string | number; disabled?: boolean; label?: string; children?: ReactNode }>(node)) return;
    if (node.type === "option") {
      const label = node.props.label || labelOf(node.props.children);
      result.push({ value: String(node.props.value ?? label), label, disabled: !!node.props.disabled, group });
    } else if (node.type === "optgroup") {
      result.push(...readChoices(node.props.children, node.props.label));
    } else if (node.type === Fragment) {
      result.push(...readChoices(node.props.children, group));
    }
  });
  return result;
}

export function GlassSelect({ children, value, defaultValue, onChange, onClick, className = "", disabled,
  "aria-label": ariaLabel, ...props }: Props) {
  const choices = useMemo(() => readChoices(children), [children]);
  const [localValue, setLocalValue] = useState(String(defaultValue ?? choices[0]?.value ?? ""));
  const selectedValue = String(value ?? localValue);
  const selected = choices.find((choice) => choice.value === selectedValue);
  const associatedLabel = useSyncExternalStore(subscribe, () => props.id
    ? [...document.querySelectorAll<HTMLLabelElement>("label[for]")]
      .find((item) => item.htmlFor === props.id)?.textContent?.trim() || ""
    : "", () => "");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const openRef = useRef(false);
  const activeRef = useRef(0);
  const nativeRef = useRef<HTMLSelectElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listId = useId();
  function setOpenNow(next: boolean) { openRef.current = next; setOpen(next); }
  function setActiveNow(next: number) { activeRef.current = next; setActive(next); }
  useEffect(() => {
    const form = nativeRef.current?.form;
    if (!form) return;
    const reset = () => requestAnimationFrame(() => {
      if (nativeRef.current) setLocalValue(nativeRef.current.value);
    });
    form.addEventListener("reset", reset);
    return () => form.removeEventListener("reset", reset);
  }, []);
  function choose(next: string) {
    const native = nativeRef.current;
    if (!native) return;
    native.value = next;
    setLocalValue(next);
    onChange?.({ target: native, currentTarget: native } as ChangeEvent<HTMLSelectElement>);
    native.dispatchEvent(new Event("glass-field-change", { bubbles: true }));
    setOpenNow(false);
    triggerRef.current?.focus();
  }
  function keyboard(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      const initial = openRef.current ? activeRef.current : Math.max(0, choices.findIndex((choice) => choice.value === selectedValue));
      let next = initial;
      for (let count = 0; count < choices.length; count++) {
        next = (next + direction + choices.length) % choices.length;
        if (!choices[next].disabled) break;
      }
      setActiveNow(next);
      setOpenNow(true);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (openRef.current && choices[activeRef.current] && !choices[activeRef.current].disabled)
        choose(choices[activeRef.current].value);
      else setOpenNow(true);
    } else if (event.key === "Escape" || event.key === "Tab") setOpenNow(false);
  }
  return <div className={`glass-select ${className}`} data-open={open || undefined}>
    <select {...props} ref={nativeRef} className="glass-select-native" aria-hidden="true" tabIndex={-1}
      value={selectedValue} disabled={disabled} onClick={(event) => { event.preventDefault(); setOpenNow(true); onClick?.(event); }}
      onChange={(event) => { setLocalValue(event.target.value); onChange?.(event); }}>
      {children}
    </select>
    <button ref={triggerRef} type="button" className="glass-select-trigger" disabled={disabled}
      role="combobox" aria-expanded={open} aria-haspopup="listbox" aria-controls={open ? listId : undefined}
      aria-activedescendant={open && choices[active] ? `${listId}-${active}` : undefined}
      aria-label={ariaLabel || associatedLabel || selected?.label || undefined}
      onClick={() => { setActiveNow(Math.max(0, choices.findIndex((choice) => choice.value === selectedValue))); setOpenNow(true); }}
      onKeyDown={keyboard}>
      <span className="glass-select-value">{selected?.label || (selectedValue ? selectedValue : "—")}</span>
      <ChevronDown size={17} aria-hidden="true" />
    </button>
    {open && <ControlPopover anchor={triggerRef} onClose={() => setOpenNow(false)} className="glass-select-popover">
      <div id={listId} role="listbox" aria-label={ariaLabel || associatedLabel || undefined} className="glass-select-options">
        {choices.map((choice, index) => <div role="presentation" key={`${choice.value}-${index}`}>
          {choice.group && (index === 0 || choices[index - 1].group !== choice.group) &&
            <div className="glass-select-group">{choice.group}</div>}
          <button type="button" id={`${listId}-${index}`} role="option" aria-selected={choice.value === selectedValue}
            className="glass-select-option" data-active={index === active || undefined} data-value={choice.value}
            disabled={choice.disabled} onClick={() => choose(choice.value)}>
            <span>{choice.label}</span>{choice.value === selectedValue && <Check size={17} aria-hidden="true" />}
          </button>
        </div>)}
      </div>
    </ControlPopover>}
  </div>;
}
