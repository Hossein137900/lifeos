"use client";

import { useEffect } from "react";
import type { Locale } from "@/src/i18n/text";

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
let fieldErrorId = 0;

function errorText(field: Field, locale: Locale) {
  const validity = field.validity;
  const lengthField = field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ? field : null;
  const rangeField = field instanceof HTMLInputElement ? field : null;
  if (validity.customError) return field.validationMessage;
  if (locale === "fa") {
    if (validity.valueMissing) return "تکمیل این فیلد لازم است.";
    if (validity.typeMismatch) return "مقدار واردشده با قالب این فیلد سازگار نیست.";
    if (validity.patternMismatch) return "قالب مقدار واردشده درست نیست.";
    if (validity.tooShort) return `حداقل ${lengthField?.minLength} نویسه وارد کنید.`;
    if (validity.tooLong) return `حداکثر ${lengthField?.maxLength} نویسه مجاز است.`;
    if (validity.rangeUnderflow) return `مقدار باید حداقل ${rangeField?.min} باشد.`;
    if (validity.rangeOverflow) return `مقدار باید حداکثر ${rangeField?.max} باشد.`;
    if (validity.stepMismatch) return "مقدار باید با گام مجاز هماهنگ باشد.";
    return "مقدار این فیلد را بررسی کنید.";
  }
  if (validity.valueMissing) return "This field is required.";
  if (validity.typeMismatch) return "Enter a value in the expected format.";
  if (validity.patternMismatch) return "Check the format of this value.";
  if (validity.tooShort) return `Enter at least ${lengthField?.minLength} characters.`;
  if (validity.tooLong) return `Use no more than ${lengthField?.maxLength} characters.`;
  if (validity.rangeUnderflow) return `Use a value of at least ${rangeField?.min}.`;
  if (validity.rangeOverflow) return `Use a value of at most ${rangeField?.max}.`;
  if (validity.stepMismatch) return "Use an allowed increment.";
  return "Check this field's value.";
}

function anchorFor(field: Field) {
  return field.closest(".glass-select, .glass-temporal, .auth-input") || field;
}

function visibleControl(field: Field) {
  return field instanceof HTMLSelectElement
    ? anchorFor(field).querySelector<HTMLButtonElement>(".glass-select-trigger") : null;
}

function withoutErrorDescription(element: HTMLElement, id: string) {
  const remaining = (element.getAttribute("aria-describedby") || "")
    .split(/\s+/).filter((part) => part && part !== id);
  if (remaining.length) element.setAttribute("aria-describedby", remaining.join(" "));
  else element.removeAttribute("aria-describedby");
}

function clearError(field: Field) {
  const id = field.dataset.fieldErrorId;
  if (!id) return;
  document.getElementById(id)?.remove();
  field.removeAttribute("aria-invalid");
  withoutErrorDescription(field, id);
  const visible = visibleControl(field);
  visible?.removeAttribute("aria-invalid");
  if (visible) withoutErrorDescription(visible, id);
  anchorFor(field).classList.remove("field-invalid");
  delete field.dataset.fieldErrorId;
}

export function FormFieldFeedback({ locale }: { locale: Locale }) {
  useEffect(() => {
    const queuedFocus = new WeakSet<HTMLFormElement>();
    function invalid(event: Event) {
      const field = event.target;
      if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement ||
        field instanceof HTMLTextAreaElement) || !field.form) return;
      event.preventDefault();
      const anchor = anchorFor(field);
      let id = field.dataset.fieldErrorId;
      if (!id) {
        id = `field-error-${++fieldErrorId}`;
        field.dataset.fieldErrorId = id;
        const message = document.createElement("p");
        message.id = id;
        message.className = "field-error";
        message.setAttribute("role", "alert");
        anchor.insertAdjacentElement("afterend", message);
      }
      const message = document.getElementById(id);
      if (message) message.textContent = errorText(field, locale);
      const controls: HTMLElement[] = [field];
      const visible = visibleControl(field);
      if (visible) controls.push(visible);
      for (const control of controls) {
        control.setAttribute("aria-invalid", "true");
        const describedBy = (control.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean);
        if (!describedBy.includes(id)) control.setAttribute("aria-describedby", [...describedBy, id].join(" "));
      }
      anchor.classList.add("field-invalid");
      if (!queuedFocus.has(field.form)) {
        queuedFocus.add(field.form);
        requestAnimationFrame(() => {
          const target = field instanceof HTMLSelectElement
            ? anchor.querySelector<HTMLButtonElement>(".glass-select-trigger") || field : field;
          if (target.isConnected) {
            target.focus({ preventScroll: true });
            anchor.scrollIntoView({ block: "center", behavior: "auto" });
          }
          if (field.form) queuedFocus.delete(field.form);
        });
      }
    }
    function changed(event: Event) {
      const field = event.target;
      if (field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement) {
        if (field.validity.valid) clearError(field);
      }
    }
    document.addEventListener("invalid", invalid, true);
    document.addEventListener("input", changed);
    document.addEventListener("change", changed);
    document.addEventListener("glass-field-change", changed, true);
    return () => {
      document.removeEventListener("invalid", invalid, true);
      document.removeEventListener("input", changed);
      document.removeEventListener("change", changed);
      document.removeEventListener("glass-field-change", changed, true);
    };
  }, [locale]);
  return null;
}
