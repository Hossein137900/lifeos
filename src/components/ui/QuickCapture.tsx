"use client";

import { toastFetch } from "@/src/components/ui/toast";


import { GlassSelect } from "@/src/components/ui/GlassSelect";
import { newOperationId } from "@/src/core/ids/operation-id";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Locale } from "@/src/i18n/text";
import { FileUploader, type UploadedFile } from "./FileUploader";

type InboxItem = {
  id: string;
  kind: "text" | "link" | "task" | "file" | "photo" | "audio" | "expense";
  content: string;
  draft: boolean;
  version: number;
};
const target = {
  text: "note",
  link: "bookmark",
  task: "task",
  expense: "expense",
} as const;
const destination = {
  note: "notes",
  bookmark: "bookmarks",
  task: "tasks",
} as const;

type Account = { id: string; name: string; currency: string };
export function QuickCapture({
  locale,
  initial,
  accounts,
  recentKinds,
}: {
  locale: Locale;
  initial: InboxItem[];
  accounts: Account[];
  recentKinds: InboxItem["kind"][];
}) {
  const fa = locale === "fa";
  const [items, setItems] = useState(initial);
  const [kind, setKind] = useState<"text" | "link" | "task" | "expense">(
    "text",
  );
  const [recent, setRecent] = useState(recentKinds);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [operationId, setOperationId] = useState(() => newOperationId());
  const [titles, setTitles] = useState<Record<string, string>>({});
  const [expenseFields, setExpenseFields] = useState<
    Record<string, { accountId: string; amount: string; category: string }>
  >({});
  const [recording, setRecording] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const recordingStream = useRef<MediaStream | null>(null);
  const discardRecording = useRef(false);
  useEffect(() => {
    discardRecording.current = false;
    return () => {
      discardRecording.current = true;
      if (recorder.current?.state === "recording") recorder.current.stop();
      recordingStream.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);
  async function capture(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      const response = await toastFetch("/api/inbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          content: data.get("content"),
          draft: data.get("draft") === "on",
          operationId,
        }),
      });
      if (!response.ok) throw new Error();
      const item: InboxItem = await response.json();
      setItems((current) => [item, ...current]);
      setOperationId(newOperationId());
      form.reset();
      setRecent((current) =>
        [kind, ...current.filter((value) => value !== kind)].slice(0, 4),
      );
    } catch {
      setError(
        fa
          ? "ثبت انجام نشد. متن شما در فرم باقی مانده است."
          : "Capture failed. Your input remains in the form.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function convert(item: InboxItem) {
    if (!(item.kind in target)) return;
    const targetType = target[item.kind as keyof typeof target];
    setBusy(true);
    setError("");
    try {
      const response = await toastFetch(`/api/inbox/${item.id}/convert`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetType,
          title: titles[item.id] || item.content.slice(0, 100),
          ...(item.kind === "expense"
            ? {
                ...expenseFields[item.id],
                accountId: expenseFields[item.id]?.accountId ?? accounts[0]?.id,
              }
            : {}),
          expectedVersion: item.version,
          operationId: newOperationId(),
        }),
      });
      if (!response.ok) throw new Error();
      setItems((current) => current.filter((value) => value.id !== item.id));
    } catch {
      setError(
        fa
          ? "تبدیل انجام نشد. عنوان و نسخه را بررسی کنید."
          : "Conversion failed. Check the title or version.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function captureFile(file: UploadedFile) {
    const kind: InboxItem["kind"] = file.mime.startsWith("image/")
      ? "photo"
      : file.mime.startsWith("audio/")
        ? "audio"
        : "file";
    const response = await toastFetch("/api/inbox", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind,
        content: file.filename,
        attachmentId: file.id,
        draft: false,
        operationId: newOperationId(),
      }),
    });
    if (!response.ok)
      throw new Error(
        fa
          ? "فایل ذخیره شد اما ثبت اینباکس انجام نشد. فایل را در بخش فایل‌ها ببینید."
          : "File saved, but inbox capture failed. Find it in Files.",
      );
    const item: InboxItem = await response.json();
    setItems((current) => [item, ...current]);
    setRecent((current) =>
      [kind, ...current.filter((value) => value !== kind)].slice(0, 4),
    );
  }
  async function startRecording() {
    setError("");
    if (
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setError(
        fa
          ? "ضبط در این مرورگر پشتیبانی نمی‌شود؛ فایل صوتی را اضافه کنید."
          : "Recording is unsupported; upload an audio file instead.",
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = [
        "audio/webm;codecs=opus",
        "audio/ogg;codecs=opus",
        "audio/mp4",
      ].find((value) => MediaRecorder.isTypeSupported(value));
      if (!mime) {
        stream.getTracks().forEach((track) => track.stop());
        throw new Error("UNSUPPORTED_FORMAT");
      }
      const chunks: BlobPart[] = [];
      const instance = new MediaRecorder(stream, { mimeType: mime });
      instance.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      instance.onstop = () => {
        void (async () => {
          stream.getTracks().forEach((track) => track.stop());
          recordingStream.current = null;
          setRecording(false);
          if (discardRecording.current) return;
          if (!chunks.length) return;
          setBusy(true);
          try {
            const extension = mime.includes("webm")
              ? "webm"
              : mime.includes("ogg")
                ? "ogg"
                : "m4a";
            const filename = `recording-${new Date().toISOString().replaceAll(":", "-")}.${extension}`;
            const form = new FormData();
            form.set("file", new File(chunks, filename, { type: mime }));
            form.set("filename", filename);
            form.set("operationId", newOperationId());
            const response = await toastFetch("/api/files", {
              method: "POST",
              body: form,
              toastSuccess: false,
            });
            if (!response.ok) throw new Error("UPLOAD_FAILED");
            await captureFile((await response.json()) as UploadedFile);
          } catch {
            setError(
              fa
                ? "ضبط انجام شد ولی ذخیره نشد. دوباره تلاش کنید."
                : "Recording finished but could not be saved. Try again.",
            );
          } finally {
            setBusy(false);
          }
        })();
      };
      instance.start();
      recorder.current = instance;
      recordingStream.current = stream;
      setRecording(true);
    } catch {
      setError(
        fa
          ? "اجازهٔ میکروفون داده نشد یا فرمت ضبط پشتیبانی نمی‌شود."
          : "Microphone permission or recording format is unavailable.",
      );
    }
  }
  function stopRecording() {
    if (recorder.current?.state === "recording") recorder.current.stop();
  }
  return (
    <section className="content-card glass-panel module-section">
      <h2>{fa ? "ثبت سریع" : "Quick capture"}</h2>
      {recent.length > 0 && (
        <div
          className="module-actions"
          role="group"
          aria-label={fa ? "ثبت‌های اخیر" : "Recent captures"}
        >
          <span>{fa ? "ثبت‌های اخیر:" : "Recent:"}</span>
          {recent.map((value) =>
            value === "file" || value === "photo" || value === "audio" ? (
              <a key={value} className="module-chip" href="#quick-upload">
                {value === "file"
                  ? fa
                    ? "فایل"
                    : "File"
                  : value === "photo"
                    ? fa
                      ? "عکس"
                      : "Photo"
                    : fa
                      ? "صوت"
                      : "Audio"}
              </a>
            ) : (
              <button
                key={value}
                type="button"
                className="module-chip"
                onClick={() => setKind(value)}
              >
                {value === "text"
                  ? fa
                    ? "متن"
                    : "Text"
                  : value === "task"
                    ? fa
                      ? "کار"
                      : "Task"
                    : value === "link"
                      ? fa
                        ? "لینک"
                        : "Link"
                      : fa
                        ? "هزینه"
                        : "Expense"}
              </button>
            ),
          )}
        </div>
      )}
      <div
        className="module-actions"
        role="group"
        aria-label={fa ? "نوع ثبت" : "Capture type"}
      >
        {(["text", "task", "link", "expense"] as const).map((value) => (
          <button
            key={value}
            type="button"
            className={kind === value ? "module-chip selected" : "module-chip"}
            onClick={() => setKind(value)}
          >
            {value === "text"
              ? fa
                ? "متن"
                : "Text"
              : value === "task"
                ? fa
                  ? "کار"
                  : "Task"
                : value === "link"
                  ? fa
                    ? "لینک"
                    : "Link"
                  : fa
                    ? "هزینه"
                    : "Expense"}
          </button>
        ))}
      </div>
      <form className="module-form" onSubmit={capture} key={kind}>
        <label className="field-label" htmlFor="capture-content">
          {kind === "link"
            ? "URL"
            : kind === "task"
              ? fa
                ? "عنوان کار"
                : "Task title"
              : kind === "expense"
                ? fa
                  ? "شرح هزینه"
                  : "Expense description"
                : fa
                  ? "متن"
                  : "Text"}
        </label>
        {kind === "text" ? (
          <textarea
            id="capture-content"
            name="content"
            rows={3}
            required
            maxLength={4000}
          />
        ) : (
          <input
            id="capture-content"
            name="content"
            type={kind === "link" ? "url" : "text"}
            dir={kind === "link" ? "ltr" : undefined}
            required
            maxLength={4000}
          />
        )}
        <label className="quality-check">
          <input name="draft" type="checkbox" />
          {fa ? "پیش‌نویس" : "Draft"}
        </label>
        <button className="primary-button" type="submit" disabled={busy}>
          {fa ? "ذخیره در اینباکس" : "Save to inbox"}
        </button>
      </form>
      <h3 id="quick-upload">
        {fa ? "فایل، عکس یا صوت" : "File, photo or audio"}
      </h3>
      <button
        className="secondary-button"
        type="button"
        disabled={busy}
        onClick={() => (recording ? stopRecording() : void startRecording())}
      >
        {recording
          ? fa
            ? "پایان و ذخیرهٔ ضبط"
            : "Stop and save recording"
          : fa
            ? "ضبط صدا"
            : "Record audio"}
      </button>
      {recording && (
        <p role="status">
          {fa ? "میکروفون فعال است." : "Microphone is recording."}
        </p>
      )}
      <FileUploader locale={locale} onUploaded={captureFile} toastSuccess={false} />
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <h2>{fa ? "اینباکس" : "Inbox"}</h2>
      {items.length ? (
        <div className="item-list">
          {items.map((item) => (
            <div className="list-row" key={item.id}>
              <span className="row-main">
                <strong>{item.content.slice(0, 150)}</strong>
                <small>
                  {item.kind}
                  {item.draft ? (fa ? " · پیش‌نویس" : " · draft") : ""}
                </small>
              </span>
              {item.kind in target ? (
                <div className="module-actions">
                  <input
                    aria-label={fa ? "عنوان نهایی" : "Final title"}
                    value={titles[item.id] ?? item.content.slice(0, 100)}
                    onChange={(event) =>
                      setTitles((current) => ({
                        ...current,
                        [item.id]: event.target.value,
                      }))
                    }
                    maxLength={200}
                  />
                  {item.kind === "expense" && (
                    <>
                      <GlassSelect
                        aria-label={fa ? "حساب هزینه" : "Expense account"}
                        value={
                          expenseFields[item.id]?.accountId ??
                          accounts[0]?.id ??
                          ""
                        }
                        onChange={(event) =>
                          setExpenseFields((current) => ({
                            ...current,
                            [item.id]: {
                              accountId: event.target.value,
                              amount: current[item.id]?.amount ?? "",
                              category: current[item.id]?.category ?? "General",
                            },
                          }))
                        }
                      >
                        {accounts.map((account) => (
                          <option key={account.id} value={account.id}>
                            {account.name} ({account.currency})
                          </option>
                        ))}
                      </GlassSelect>
                      <input
                        aria-label={fa ? "مبلغ" : "Amount"}
                        inputMode="decimal"
                        placeholder={fa ? "مبلغ" : "Amount"}
                        value={expenseFields[item.id]?.amount ?? ""}
                        onChange={(event) =>
                          setExpenseFields((current) => ({
                            ...current,
                            [item.id]: {
                              accountId:
                                current[item.id]?.accountId ??
                                accounts[0]?.id ??
                                "",
                              amount: event.target.value,
                              category: current[item.id]?.category ?? "General",
                            },
                          }))
                        }
                      />
                      <input
                        aria-label={fa ? "دسته" : "Category"}
                        placeholder={fa ? "دسته" : "Category"}
                        value={expenseFields[item.id]?.category ?? "General"}
                        onChange={(event) =>
                          setExpenseFields((current) => ({
                            ...current,
                            [item.id]: {
                              accountId:
                                current[item.id]?.accountId ??
                                accounts[0]?.id ??
                                "",
                              amount: current[item.id]?.amount ?? "",
                              category: event.target.value,
                            },
                          }))
                        }
                      />
                    </>
                  )}
                  <button
                    className="secondary-button"
                    type="button"
                    disabled={
                      busy || (item.kind === "expense" && !accounts.length)
                    }
                    onClick={() => void convert(item)}
                  >
                    {fa ? "تبدیل" : "Convert"}
                  </button>
                  {item.kind === "expense" && !accounts.length && (
                    <Link href={`/${locale}/finance`}>
                      {fa
                        ? "اول یک حساب مالی بسازید"
                        : "Create a financial account first"}
                    </Link>
                  )}
                </div>
              ) : (
                <small>{fa ? "فایل ذخیره شده است" : "File is saved"}</small>
              )}
            </div>
          ))}
        </div>
      ) : (
        <p className="empty-message">
          {fa
            ? "اینباکس خالی است. یک مورد ثبت کنید."
            : "Inbox is empty. Capture something."}
        </p>
      )}
      <div className="module-actions">
        <Link
          className="secondary-button"
          href={`/${locale}/${destination.note}`}
        >
          {fa ? "یادداشت‌ها" : "Notes"}
        </Link>
        <Link
          className="secondary-button"
          href={`/${locale}/${destination.task}`}
        >
          {fa ? "کارها" : "Tasks"}
        </Link>
        <Link
          className="secondary-button"
          href={`/${locale}/${destination.bookmark}`}
        >
          {fa ? "لینک‌ها" : "Links"}
        </Link>
      </div>
    </section>
  );
}
