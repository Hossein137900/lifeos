"use client";

import { toastFetch } from "@/src/components/ui/toast";

import { useState, type RefObject } from "react";
import type { Locale } from "@/src/i18n/text";
import { useHydrated } from "@/src/components/ui/useHydrated";

export function BookmarkMetadataButton({ locale, formRef }: { locale: Locale; formRef: RefObject<HTMLFormElement | null> }) {
  const fa = locale === "fa";
  const ready = useHydrated();
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  async function fill() {
    const form = formRef.current;
    const url = form?.elements.namedItem("url");
    if (!(url instanceof HTMLInputElement) || !url.reportValidity()) return;
    setLoading(true);
    setMessage("");
    try {
      const response = await toastFetch("/api/bookmarks/metadata", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.value }),
      });
      if (!response.ok) throw new Error();
      const details: { title: string; description: string } = await response.json();
      const title = form?.elements.namedItem("title");
      const description = form?.elements.namedItem("description");
      if (details.title && title instanceof HTMLInputElement) title.value = details.title;
      if (details.description && description instanceof HTMLTextAreaElement) description.value = details.description;
      setMessage(fa ? "اطلاعات صفحه دریافت شد. پیش از ذخیره می‌توانید آن را ویرایش کنید." : "Page details loaded. You can edit them before saving.");
    } catch {
      setMessage(fa ? "دریافت اطلاعات صفحه ممکن نشد؛ عنوان و توضیح را دستی وارد کنید." : "Could not load page details. You can enter the title and description manually.");
    } finally { setLoading(false); }
  }

  return <div className="module-actions">
    <button className="secondary-button" type="button" disabled={!ready || loading} onClick={() => void fill()}>
      {loading ? (fa ? "در حال دریافت…" : "Loading…") : (fa ? "دریافت اطلاعات صفحه" : "Fetch page details")}
    </button>
    {message && <small role="status" aria-live="polite">{message}</small>}
  </div>;
}
