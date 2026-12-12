"use client";

import { toast, toastFetch } from "@/src/components/ui/toast";


import { GlassDateInput } from "@/src/components/ui/GlassTemporalInput";
import { newOperationId } from "@/src/core/ids/operation-id";
import { lazy, Suspense, useDeferredValue, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { Locale } from "@/src/i18n/text";
import {
  cacheNote,
  copyQueuedNote,
  queueNoteChange,
  queuedNotes,
  syncNotes,
} from "@/src/pwa/note-sync";

const SafeMarkdownPreview = lazy(() => import("./SafeMarkdownPreview"));

type Note = {
  id: string;
  title: string;
  body: string;
  journalDate: string | null;
  tags: string[];
  version: number;
};
type Draft = {
  title: string;
  body: string;
  journalDate: string | null;
  tags: string;
};

export function NoteEditor({
  locale,
  initial,
  ownerId,
}: {
  locale: Locale;
  initial: Note;
  ownerId: string;
}) {
  const fa = locale === "fa";
  const router = useRouter();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  const [note, setNote] = useState(initial);
  const [draft, setDraft] = useState<Draft>({
    title: initial.title,
    body: initial.body,
    journalDate: initial.journalDate,
    tags: initial.tags.join(", "),
  });
  const [preview, setPreview] = useState(false);
  const previewBody = useDeferredValue(draft.body);
  const draftRef = useRef(draft);
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);
  const savingRef = useRef(false);
  const pendingWriteRef = useRef<Promise<boolean> | null>(null);
  const [status, setStatus] = useState<
    "saved" | "dirty" | "saving" | "queued" | "error" | "conflict"
  >("saved");
  const [remote, setRemote] = useState<Note | null>(null);
  const [error, setError] = useState("");
  const [createdTaskId, setCreatedTaskId] = useState<string | null>(null);
  function payload(value: Draft) {
    return {
      title: value.title,
      body: value.body,
      journalDate: value.journalDate,
      tags: value.tags
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
    };
  }
  function change(patch: Partial<Draft>) {
    const next = { ...draftRef.current, ...patch };
    draftRef.current = next;
    setDraft(next);
    setStatus("dirty");
    pendingWriteRef.current = queueNoteChange(
      ownerId,
      note.id,
      note.version,
      "update",
      payload(next),
    )
      .then(() => true)
      .catch(() => {
        setStatus("error");
        setError(
          fa
            ? "فضای ذخیرهٔ آفلاین در دسترس نیست یا پر شده است. متن را کپی کنید و فضای دستگاه را بررسی کنید."
            : "Offline storage is unavailable or full. Copy your text and check device storage.",
        );
        return false;
      });
  }
  useEffect(() => {
    let active = true;
    void cacheNote(ownerId, initial).catch(() => undefined);
    void queuedNotes(ownerId)
      .then((items) => {
        const last = items
          .filter(
            (item) => item.entityId === initial.id && item.action !== "delete",
          )
          .at(-1);
        if (!active || !last) return;
        const saved = last.payload as ReturnType<typeof payload>;
        const recovered = {
          title: saved.title,
          body: saved.body,
          journalDate: saved.journalDate,
          tags: saved.tags.join(", "),
        };
        draftRef.current = recovered;
        setDraft(recovered);
        setStatus("dirty");
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [ownerId, initial]);
  useEffect(() => {
    let active = true;
    const refresh = () => {
      void queuedNotes(ownerId)
        .then(async (items) => {
          if (!active) return;
          const current = items.filter((item) => item.entityId === note.id);
          const conflict = current.find((item) => item.status === "conflict");
          if (conflict) {
            setRemote((conflict.remote as Note | null) || null);
            setStatus("conflict");
            return;
          }
          if (current.length) return;
          const response = await toastFetch(`/api/notes/${note.id}`, {
            cache: "no-store",
          }).catch(() => null);
          if (!active || !response?.ok) return;
          const latest = (await response.json()) as Note;
          setNote(latest);
          setStatus((value) => (value === "queued" ? "saved" : value));
        })
        .catch(() => undefined);
    };
    window.addEventListener("lifeos-offline-sync", refresh);
    return () => {
      active = false;
      window.removeEventListener("lifeos-offline-sync", refresh);
    };
  }, [ownerId, note.id]);
  useEffect(() => {
    if (status !== "dirty") return;
    const snapshot = draft;
    const timer = setTimeout(async () => {
      if (savingRef.current) return;
      savingRef.current = true;
      setStatus("saving");
      try {
        if (pendingWriteRef.current && !(await pendingWriteRef.current))
          throw new Error("OFFLINE_STORE_FAILED");
        await syncNotes(ownerId);
        const remaining = (await queuedNotes(ownerId)).filter(
          (item) => item.entityId === note.id,
        );
        const conflict = remaining.find((item) => item.status === "conflict");
        if (conflict) {
          setRemote((conflict.remote as Note | null) || null);
          setStatus("conflict");
          return;
        }
        if (remaining.length) {
          setStatus("queued");
          return;
        }
        const response = await toastFetch(`/api/notes/${note.id}`, {
          cache: "no-store",
        });
        if (!response.ok) {
          setStatus("queued");
          return;
        }
        const data = (await response.json()) as Note;
        setNote(data);
        setStatus(
          JSON.stringify(draftRef.current) === JSON.stringify(snapshot)
            ? "saved"
            : "dirty",
        );
      } catch {
        setStatus("error");
        setError(
          fa
            ? "ذخیره انجام نشد. متن شما در این صفحه باقی مانده است."
            : "Save failed. Your text remains on this page.",
        );
      } finally {
        savingRef.current = false;
      }
    }, 850);
    return () => clearTimeout(timer);
  }, [draft, status, note.id, note.version, fa, ownerId]);
  async function saveCopy() {
    const queued = (await queuedNotes(ownerId)).some(
      (item) => item.entityId === note.id,
    );
    if (queued) {
      try {
        const copyId = await copyQueuedNote(ownerId, note.id);
        toast.success(fa ? "نسخهٔ جداگانهٔ یادداشت ذخیره شد." : "A separate note copy was saved.");
        router.push(`/${locale}/notes/${copyId}`);
      } catch {
        toast.error(fa ? "نسخهٔ جداگانهٔ یادداشت ذخیره نشد." : "Could not save a separate note copy.");
        setError(
          fa ? "نسخهٔ جدا ذخیره نشد." : "Could not save a separate copy.",
        );
      }
      return;
    }
    const response = await toastFetch("/api/notes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: `${draft.title} (${fa ? "نسخه" : "copy"})`,
        body: draft.body,
        journalDate: draft.journalDate,
        tags: draft.tags
          .split(",")
          .map((tag) => tag.trim())
          .filter(Boolean),
        operationId: newOperationId(),
      }),
    });
    if (response.ok)
      router.push(`/${locale}/notes/${(await response.json()).id}`);
    else
      setError(fa ? "نسخهٔ جدا ذخیره نشد." : "Could not save a separate copy.");
  }
  async function remove() {
    if (!window.confirm(fa ? "این یادداشت حذف شود؟" : "Delete this note?"))
      return;
    try {
      await queueNoteChange(ownerId, note.id, note.version, "delete", {});
      await syncNotes(ownerId);
      const remaining = (await queuedNotes(ownerId)).filter(
        (item) => item.entityId === note.id,
      );
      if (!remaining.length) {
        toast.success(fa ? "یادداشت حذف شد." : "Note deleted.");
        router.push(`/${locale}/notes`);
      } else {
        toast.warning(fa ? "حذف یادداشت در صف همگام‌سازی قرار گرفت." : "Note deletion is queued for sync.");
        setStatus(
          remaining.some((item) => item.status === "conflict")
            ? "conflict"
            : "queued",
        );
      }
    } catch {
      toast.error(fa ? "حذف یادداشت در صف قرار نگرفت." : "Could not queue note deletion.");
      setError(
        fa
          ? "حذف در صف قرار نگرفت. فضای دستگاه را بررسی کنید."
          : "Could not queue deletion. Check device storage.",
      );
    }
  }
  function insertChecklist() {
    const textarea = bodyRef.current;
    if (!textarea) return;
    const start =
      draft.body.lastIndexOf("\n", Math.max(0, textarea.selectionStart - 1)) +
      1;
    if (/^\s*[-*]?\s*\[[ xX]\]/.test(draft.body.slice(start))) return;
    change({
      body: `${draft.body.slice(0, start)}- [ ] ${draft.body.slice(start)}`,
    });
    textarea.focus();
  }
  function toggleChecklist(index: number) {
    const lines = draftRef.current.body.split("\n");
    const match = lines[index]?.match(/^(\s*[-*]\s*\[)([ xX])(\]\s*.*)$/);
    if (!match) return;
    lines[index] = `${match[1]}${match[2] === " " ? "x" : " "}${match[3]}`;
    change({ body: lines.join("\n") });
  }
  async function convertSelection() {
    const textarea = bodyRef.current;
    const selected = textarea
      ? draft.body.slice(textarea.selectionStart, textarea.selectionEnd).trim()
      : "";
    if (!selected || status !== "saved") {
      setError(
        fa
          ? "ابتدا بخشی از متن را انتخاب کنید و منتظر ذخیرهٔ یادداشت بمانید."
          : "Select part of the text and wait until the note is saved.",
      );
      return;
    }
    setError("");
    const response = await toastFetch(`/api/notes/${note.id}/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: selected,
        expectedVersion: note.version,
        operationId: newOperationId(),
      }),
    });
    if (!response.ok) {
      setError(
        fa
          ? "تبدیل به کار انجام نشد. نسخهٔ یادداشت را بررسی کنید."
          : "Could not create a task. Check the note version.",
      );
      return;
    }
    setCreatedTaskId(((await response.json()) as { id: string }).id);
    router.refresh();
  }
  const label = {
    saved: fa ? "ذخیره‌شده" : "Saved",
    dirty: fa ? "تغییرات ذخیره‌نشده" : "Unsaved changes",
    saving: fa ? "در حال ذخیره" : "Saving",
    queued: fa ? "در صف همگام‌سازی" : "Queued for sync",
    error: fa ? "خطای ذخیره" : "Save error",
    conflict: fa ? "تداخل نسخه" : "Version conflict",
  }[status];
  const checklist = draft.body
    .split("\n")
    .map((line, index) => {
      const match = line.match(/^\s*[-*]\s*\[([ xX])\]\s*(.*)$/);
      return match
        ? { index, checked: match[1] !== " ", text: match[2] }
        : null;
    })
    .filter(
      (item): item is { index: number; checked: boolean; text: string } =>
        item !== null,
    );
  return (
    <section className="content-card glass-panel module-section">
      <div className="module-actions">
        <h2>{fa ? "ویرایش یادداشت" : "Edit note"}</h2>
        <span role="status">{label}</span>
      </div>
      <div className="module-form">
        <label className="field-label" htmlFor="note-title">
          {fa ? "عنوان" : "Title"}
        </label>
        <input
          id="note-title"
          readOnly={!ready}
          value={draft.title}
          onChange={(event) => change({ title: event.target.value })}
          maxLength={200}
        />
        <label className="field-label" htmlFor="note-body">
          {fa
            ? "متن ساده؛ برای چک‌لیست از [ ] استفاده کنید"
            : "Plain text; use [ ] for checklist items"}
        </label>
        <textarea
          id="note-body"
          readOnly={!ready}
          ref={bodyRef}
          value={draft.body}
          onChange={(event) => change({ body: event.target.value })}
          rows={12}
          maxLength={200000}
        />
        {checklist.length > 0 && (
          <div
            className="note-checklist"
            role="group"
            aria-label={fa ? "چک‌لیست یادداشت" : "Note checklist"}
          >
            <strong>{fa ? "چک‌لیست" : "Checklist"}</strong>
            {checklist.map((item) => (
              <label key={item.index}>
                <input
                  type="checkbox"
                  checked={item.checked}
                  onChange={() => toggleChecklist(item.index)}
                  disabled={!ready}
                />
                <span>
                  {item.text || (fa ? "مورد بدون متن" : "Untitled item")}
                </span>
              </label>
            ))}
          </div>
        )}
        <div className="module-actions">
          <button type="button" className="secondary-button" disabled={!ready}
            aria-controls="note-markdown-preview" aria-expanded={preview}
            onClick={() => setPreview((value) => !value)}>
            {preview ? fa ? "بستن پیش‌نمایش" : "Hide preview"
              : fa ? "پیش‌نمایش Markdown" : "Preview Markdown"}
          </button>
          <button
            type="button"
            className="secondary-button"
            disabled={!ready}
            onClick={insertChecklist}
          >
            {fa ? "افزودن چک‌لیست" : "Insert checklist item"}
          </button>
          <button
            type="button"
            className="secondary-button"
            disabled={!ready}
            onClick={() => void convertSelection()}
          >
            {fa
              ? "تبدیل متن انتخاب‌شده به کار"
              : "Turn selected text into a task"}
          </button>
        </div>
        <section id="note-markdown-preview" className="note-markdown-preview"
          role="region" aria-label={fa ? "پیش‌نمایش یادداشت" : "Note preview"} hidden={!preview}>
          {preview && <Suspense fallback={<p role="status">{fa ? "در حال بارگذاری پیش‌نمایش…" : "Loading preview…"}</p>}>
            <SafeMarkdownPreview body={previewBody} locale={locale} />
          </Suspense>}
        </section>
        {createdTaskId && (
          <Link href={`/${locale}/tasks/${createdTaskId}`}>
            {fa ? "کار ساخته‌شده را باز کنید" : "Open the created task"}
          </Link>
        )}
        <label className="field-label" htmlFor="note-tags">
          {fa ? "برچسب‌ها، با ویرگول جدا کنید" : "Tags, separated by commas"}
        </label>
        <input
          id="note-tags"
          readOnly={!ready}
          value={draft.tags}
          onChange={(event) => change({ tags: event.target.value })}
        />
        <label className="field-label" htmlFor="note-journal">
          {fa ? "روز دفتر" : "Journal day"}
        </label>
        <GlassDateInput
          id="note-journal"
          type="date"
          readOnly={!ready}
          value={draft.journalDate || ""}
          onChange={(event) =>
            change({ journalDate: event.target.value || null })
          }
        />
      </div>
      {status === "error" && (
        <button
          className="secondary-button"
          type="button"
          onClick={() => setStatus("dirty")}
        >
          {fa ? "تلاش دوباره" : "Retry save"}
        </button>
      )}
      {status === "conflict" && (
        <div className="module-section">
          <p>
            {fa
              ? "نسخهٔ دیگری تغییر کرده است. متن فعلی را می‌توانید جدا نگه دارید یا نسخهٔ سرور را باز کنید."
              : "Another version changed. Save your text separately or open the server version."}
          </p>
          <div className="module-actions">
            <button
              className="secondary-button"
              type="button"
              disabled={!ready}
              onClick={() => void saveCopy()}
            >
              {fa ? "ذخیره به‌صورت نسخهٔ جدا" : "Save as a separate copy"}
            </button>
            <button
              className="secondary-button"
              type="button"
              disabled={!ready}
              onClick={() => {
                if (!remote) return;
                setNote(remote);
                const next = {
                  title: remote.title,
                  body: remote.body,
                  journalDate: remote.journalDate,
                  tags: remote.tags.join(", "),
                };
                draftRef.current = next;
                setDraft(next);
                setStatus("saved");
              }}
            >
              {fa ? "بازکردن نسخهٔ سرور" : "Open server version"}
            </button>
          </div>
        </div>
      )}
      <div className="module-actions">
        <button
          className="secondary-button"
          type="button"
          disabled={!ready}
          onClick={() => void remove()}
        >
          {fa ? "حذف یادداشت" : "Delete note"}
        </button>
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
