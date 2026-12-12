"use client";

import { toastFetch } from "@/src/components/ui/toast";


import { GlassSelect } from "@/src/components/ui/GlassSelect";
import { newOperationId } from "@/src/core/ids/operation-id";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { Locale } from "@/src/i18n/text";
import { useHydrated } from "./useHydrated";

type FinishedSession = {
  id: string;
  startedAt: string;
  endedAt: string | null;
  startPage: number;
  endPage: number | null;
  durationSeconds: number | null;
  version: number;
};

type Book = {
  id: string;
  fileId: string;
  title: string;
  currentPage: number;
  readPage: number;
  pageCount: number | null;
  layout: "paged" | "scroll";
  zoom: number;
  bookmarks: number[];
  version: number;
  notes: { page: number; text: string }[];
  activeSession: { id: string; startedAt: string } | null;
  recentSessions: FinishedSession[];
  nextSessionCursor: string | null;
};

function PdfPage({
  doc,
  page,
  zoom,
  locale,
}: {
  doc: PDFDocumentProxy;
  page: number;
  zoom: number;
  locale: Locale;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let disposed = false;
    let cancel: (() => void) | undefined;
    void (async () => {
      try {
        const pdfPage = await doc.getPage(page);
        if (disposed || !canvasRef.current) return;
        const canvas = canvasRef.current;
        const viewport = pdfPage.getViewport({ scale: zoom });
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.floor(viewport.width * ratio);
        canvas.height = Math.floor(viewport.height * ratio);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("CANVAS_UNAVAILABLE");
        const task = pdfPage.render({
          canvas,
          canvasContext: context,
          viewport,
          transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined,
        });
        cancel = () => task.cancel();
        await task.promise;
        pdfPage.cleanup();
      } catch (reason) {
        if (
          !disposed &&
          !(
            reason instanceof Error &&
            reason.name === "RenderingCancelledException"
          )
        )
          setError(
            locale === "fa"
              ? "نمایش صفحه ناموفق بود."
              : "Could not render this page.",
          );
      }
    })();
    return () => {
      disposed = true;
      cancel?.();
    };
  }, [doc, page, zoom, locale]);
  return (
    <figure className="pdf-page">
      <canvas
        ref={canvasRef}
        aria-label={`${locale === "fa" ? "صفحه" : "Page"} ${page}`}
      />
      <figcaption>
        {locale === "fa" ? "صفحه" : "Page"} {page}
      </figcaption>
      {error && <p role="alert">{error}</p>}
    </figure>
  );
}

export function BookReader({
  locale,
  initial,
}: {
  locale: Locale;
  initial: Book;
}) {
  const fa = locale === "fa";
  const ready = useHydrated();
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [loading, setLoading] = useState(true);
  const [textState, setTextState] = useState<
    "checking" | "available" | "not-detected" | "unknown"
  >("checking");
  const [page, setPage] = useState(initial.currentPage);
  const [pageCount, setPageCount] = useState(initial.pageCount);
  const [zoom, setZoom] = useState(initial.zoom);
  const [layout, setLayout] = useState(initial.layout);
  const [password, setPassword] = useState("");
  const [retryToken, setRetryToken] = useState(0);
  const [needsPassword, setNeedsPassword] = useState(false);
  const [bookmarks, setBookmarks] = useState(initial.bookmarks);
  const [notes, setNotes] = useState(initial.notes);
  const [note, setNote] = useState(
    initial.notes.find((item) => item.page === initial.currentPage)?.text ?? "",
  );
  const [session, setSession] = useState(initial.activeSession);
  const [recentSessions, setRecentSessions] = useState(initial.recentSessions);
  const [nextSessionCursor, setNextSessionCursor] = useState(
    initial.nextSessionCursor,
  );
  const [readPage, setReadPage] = useState(initial.readPage);
  const [version, setVersion] = useState(initial.version);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    let disposed = false;
    let task: ReturnType<(typeof import("pdfjs-dist"))["getDocument"]> | null =
      null;
    void (async () => {
      setLoading(true);
      setDoc(null);
      setTextState("checking");
      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          "pdfjs-dist/build/pdf.worker.min.mjs",
          import.meta.url,
        ).toString();
        task = pdfjs.getDocument({
          url: `/api/files/${initial.fileId}/content`,
          withCredentials: true,
          ...(password ? { password } : {}),
        });
        const loaded = await task.promise;
        if (disposed) return;
        setDoc(loaded);
        setPageCount(loaded.numPages);
        setNeedsPassword(false);
        setError("");
        setPage((current) => Math.min(current, loaded.numPages));
        setLoading(false);
        try {
          let found = false;
          for (
            let number = 1;
            number <= Math.min(loaded.numPages, 3);
            number++
          ) {
            const pdfPage = await loaded.getPage(number);
            const content = await pdfPage.getTextContent();
            if (
              content.items.some((item) => "str" in item && item.str.trim())
            ) {
              found = true;
              break;
            }
          }
          if (!disposed) setTextState(found ? "available" : "not-detected");
        } catch {
          if (!disposed) setTextState("unknown");
        }
      } catch (reason) {
        if (disposed) return;
        setLoading(false);
        const name = reason instanceof Error ? reason.name : "";
        if (name === "PasswordException") {
          setNeedsPassword(true);
          setError(
            fa
              ? "PDF رمز دارد؛ رمز را وارد کنید."
              : "This PDF needs a password.",
          );
        } else if (name === "InvalidPDFException")
          setError(
            fa
              ? "ساختار PDF خراب است."
              : "The PDF is damaged.",
          );
        else
          setError(
            fa
              ? "PDF بارگذاری نشد. اتصال را بررسی کنید و دوباره تلاش کنید."
              : "Could not load the PDF. Check the connection and retry.",
          );
      }
    })();
    return () => {
      disposed = true;
      void task?.destroy();
    };
  }, [initial.fileId, password, fa, retryToken]);
  async function send(url: string, method: string, value: unknown) {
    const response = await toastFetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(value),
    });
    if (!response.ok)
      throw new Error((await response.json()).error ?? "SAVE_FAILED");
    return (await response.json()).value;
  }
  async function fetchSessions(cursor?: string) {
    const response = await toastFetch(
      `/api/books/${initial.id}/sessions${cursor ? `?cursor=${cursor}` : ""}`,
      { cache: "no-store" },
    );
    if (!response.ok) throw new Error("SESSION_LIST_FAILED");
    return (await response.json()) as {
      items: FinishedSession[];
      nextCursor: string | null;
    };
  }
  async function correctSession(
    event: React.FormEvent<HTMLFormElement>,
    item: FinishedSession,
  ) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    const form = new FormData(event.currentTarget);
    try {
      const result: {
        session: FinishedSession;
        readPage: number;
        bookVersion: number;
      } = await send(`/api/books/${initial.id}/sessions/${item.id}`, "PATCH", {
        endPage: Number(form.get("endPage")),
        reason: form.get("reason"),
        expectedVersion: item.version,
        operationId: newOperationId(),
      });
      setRecentSessions((current) =>
        current.map((entry) => (entry.id === item.id ? result.session : entry)),
      );
      setReadPage(result.readPage);
      setVersion(result.bookVersion);
      setNotice(
        fa
          ? "جلسه و پیشرفت هدف اصلاح شد."
          : "Session and goal progress corrected.",
      );
    } catch (reason) {
      const code =
        reason instanceof Error ? reason.message : "SESSION_CORRECTION_FAILED";
      setError(
        code === "VERSION_CONFLICT"
          ? fa
            ? "جلسه تغییر کرده است؛ صفحه را تازه‌سازی کنید."
            : "This session changed. Refresh the page."
          : code === "INVALID_PAGE"
            ? fa
              ? "صفحهٔ پایان نامعتبر است."
              : "The ending page is invalid."
            : fa
              ? "اصلاح جلسه انجام نشد."
              : "Could not correct the session.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function loadOlderSessions() {
    if (!nextSessionCursor) return;
    setBusy(true);
    setError("");
    try {
      const data = await fetchSessions(nextSessionCursor);
      setRecentSessions((current) => [
        ...current,
        ...data.items.filter(
          (item) => !current.some((existing) => existing.id === item.id),
        ),
      ]);
      setNextSessionCursor(data.nextCursor);
    } catch {
      setError(
        fa
          ? "جلسه‌های قدیمی بارگذاری نشدند."
          : "Could not load older sessions.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function act(
    action: "save" | "bookmark" | "note" | "start" | "finish",
  ) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (action === "save") {
        if (!pageCount) throw new Error("PDF_NOT_READY");
        const saved: Book = await send(`/api/books/${initial.id}`, "PATCH", {
          currentPage: page,
          pageCount,
          layout,
          zoom,
          expectedVersion: version,
          operationId: newOperationId(),
        });
        setVersion(saved.version);
      } else if (action === "bookmark") {
        const result: { bookmarks: number[]; version: number } = await send(
          `/api/books/${initial.id}/pages`,
          "POST",
          {
            page,
            action: bookmarks.includes(page) ? "unbookmark" : "bookmark",
            operationId: newOperationId(),
          },
        );
        setBookmarks(result.bookmarks);
        setVersion(result.version);
      } else if (action === "note") {
        await send(`/api/books/${initial.id}/pages`, "POST", {
          page,
          action: "note",
          text: note,
          operationId: newOperationId(),
        });
        setNotes((current) => [
          ...current.filter((item) => item.page !== page),
          { page, text: note },
        ]);
      } else if (action === "start") {
        const result: { id: string; startedAt: string } = await send(
          `/api/books/${initial.id}/sessions`,
          "POST",
          { action: "start", operationId: newOperationId() },
        );
        setSession(result);
      } else {
        const result: { readPage: number } = await send(
          `/api/books/${initial.id}/sessions`,
          "POST",
          { action: "finish", endPage: page, operationId: newOperationId() },
        );
        setReadPage(result.readPage);
        setSession(null);
        setVersion((current) => current + 1);
        const latest = await fetchSessions().catch(() => null);
        if (latest) {
          setRecentSessions(latest.items);
          setNextSessionCursor(latest.nextCursor);
        }
      }
      setNotice(fa ? "ذخیره شد." : "Saved.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "SAVE_FAILED");
    } finally {
      setBusy(false);
    }
  }
  const visiblePages = pageCount
    ? layout === "scroll"
      ? [page - 1, page, page + 1].filter(
          (value) => value >= 1 && value <= pageCount,
        )
      : [page]
    : [];
  return (
    <div className="page-stack">
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {error && !needsPassword && !loading && !doc && <button className="secondary-button"
        type="button" onClick={() => setRetryToken((current) => current + 1)}>
        {fa ? "تلاش دوباره برای PDF" : "Retry PDF"}</button>}
      {notice && <p role="status">{notice}</p>}
      {needsPassword && (
        <div className="content-card glass-panel module-section">
          <label className="field-label" htmlFor="pdf-password">
            {fa ? "رمز PDF" : "PDF password"}
          </label>
          <input
            id="pdf-password"
            type="password"
            onKeyDown={(event) => {
              if (event.key === "Enter") setPassword(event.currentTarget.value);
            }}
          />
          <button
            type="button"
            className="secondary-button"
            onClick={() => {
              const input = document.getElementById(
                "pdf-password",
              ) as HTMLInputElement;
              setPassword(input.value);
            }}
          >
            {fa ? "باز کردن" : "Open"}
          </button>
        </div>
      )}
      <section className="content-card glass-panel module-section">
        <div className="module-actions">
          <button
            className="secondary-button"
            type="button"
            disabled={page <= 1}
            onClick={() => {
              setPage((value) => value - 1);
              setNote(notes.find((item) => item.page === page - 1)?.text ?? "");
            }}
          >
            {fa ? "قبلی" : "Previous"}
          </button>
          <label>
            {fa ? "صفحه" : "Page"}{" "}
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={pageCount ?? undefined}
              value={page}
              onChange={(event) => {
                const next = Number(event.target.value);
                if (next >= 1 && next <= (pageCount ?? 1)) {
                  setPage(next);
                  setNote(notes.find((item) => item.page === next)?.text ?? "");
                }
              }}
            />
          </label>
          <span>/ {pageCount ?? "…"}</span>
          <button
            className="secondary-button"
            type="button"
            disabled={!pageCount || page >= pageCount}
            onClick={() => {
              setPage((value) => value + 1);
              setNote(notes.find((item) => item.page === page + 1)?.text ?? "");
            }}
          >
            {fa ? "بعدی" : "Next"}
          </button>
        </div>
        <div className="module-actions">
          <label>
            {fa ? "نمایش" : "View"}{" "}
            <GlassSelect
              value={layout}
              onChange={(event) =>
                setLayout(event.target.value as Book["layout"])
              }
            >
              <option value="paged">{fa ? "صفحه‌ای" : "Paged"}</option>
              <option value="scroll">
                {fa ? "اسکرول نزدیک" : "Nearby scroll"}
              </option>
            </GlassSelect>
          </label>
          <label>
            {fa ? "بزرگ‌نمایی" : "Zoom"}{" "}
            <GlassSelect
              value={zoom}
              onChange={(event) => setZoom(Number(event.target.value))}
            >
              {[0.75, 1, 1.25, 1.5, 2].map((value) => (
                <option value={value} key={value}>
                  {value}×
                </option>
              ))}
            </GlassSelect>
          </label>
          <button
            className="secondary-button"
            type="button"
            disabled={busy || !doc}
            onClick={() => void act("save")}
          >
            {fa ? "ذخیرهٔ جای مطالعه" : "Save reading place"}
          </button>
        </div>
        <p>
          {fa ? "پیشرفت ثبت‌شده تا صفحه" : "Recorded progress through page"}{" "}
          {readPage}.
          {fa
            ? " باز کردن یا ورق‌زدن، جلسهٔ مطالعه ثبت نمی‌کند."
            : " Opening or paging does not record a reading session."}
        </p>
        <div className="module-actions">
          {session ? (
            <button
              className="primary-button"
              type="button"
              disabled={busy}
              onClick={() => void act("finish")}
            >
              {fa ? "پایان و ثبت جلسه" : "Finish and record session"}
            </button>
          ) : (
            <button
              className="primary-button"
              type="button"
              disabled={busy || !doc}
              onClick={() => void act("start")}
            >
              {fa ? "شروع جلسهٔ مطالعه" : "Start reading session"}
            </button>
          )}
          <Link className="secondary-button" href={`/${locale}/focus`}>
            {fa ? "تایمر تمرکز" : "Focus timer"}
          </Link>
          <Link className="secondary-button" href={`/${locale}/notes`}>
            {fa ? "یادداشت‌ها" : "Notes"}
          </Link>
        </div>
      </section>
      <section className="content-card glass-panel module-section">
        <h2>{fa ? "جلسه‌های ثبت‌شده" : "Recorded reading sessions"}</h2>
        <p>
          {fa
            ? "اگر صفحهٔ پایان را اشتباه ثبت کردید، آن را اصلاح کنید؛ پیشرفت هدف دوباره محاسبه می‌شود."
            : "Correct a mistaken ending page here; goal progress is recalculated."}
        </p>
        <div className="item-list">
          {recentSessions.map((item) => (
            <form
              className="plan-step-row"
              key={`${item.id}:${item.version}`}
              onSubmit={(event) => void correctSession(event, item)}
            >
              <div>
                <label
                  className="field-label"
                  htmlFor={`session-end-${item.id}`}
                >
                  {fa ? "صفحهٔ پایان" : "Ending page"}
                </label>
                <input
                  id={`session-end-${item.id}`}
                  name="endPage"
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max={pageCount ?? undefined}
                  defaultValue={item.endPage ?? ""}
                  required
                  disabled={!ready || busy}
                />
              </div>
              <div>
                <label
                  className="field-label"
                  htmlFor={`session-reason-${item.id}`}
                >
                  {fa ? "دلیل اصلاح" : "Correction reason"}
                </label>
                <input
                  id={`session-reason-${item.id}`}
                  name="reason"
                  minLength={2}
                  maxLength={200}
                  placeholder={fa ? "مثلاً: صفحهٔ اشتباه" : "e.g. Wrong page"}
                  required
                  disabled={!ready || busy}
                />
              </div>
              <button
                className="secondary-button"
                type="submit"
                disabled={!ready || busy}
              >
                {fa ? "اصلاح جلسه" : "Correct session"}
              </button>
              <small>
                {new Date(item.startedAt).toLocaleString(
                  fa ? "fa-IR" : "en-US",
                )}{" "}
                ·{fa ? " شروع" : " start"} {item.startPage}
              </small>
            </form>
          ))}
        </div>
        {nextSessionCursor && (
          <button
            className="secondary-button"
            type="button"
            disabled={!ready || busy}
            onClick={() => void loadOlderSessions()}
          >
            {fa ? "جلسه‌های قدیمی‌تر" : "Older sessions"}
          </button>
        )}
      </section>
      {doc && textState === "not-detected" && (
        <p role="status">
          {fa
            ? "در سه صفحهٔ نخست متن انتخاب‌پذیر پیدا نشد. ممکن است PDF اسکن‌شده باشد؛ OCR در این برنامه انجام نمی‌شود."
            : "No selectable text was found in the first three pages. This may be a scanned PDF; OCR is not available."}
        </p>
      )}
      <div className="pdf-reader" aria-busy={loading}>
        {doc ? (
          visiblePages.map((number) => (
            <PdfPage
              key={number}
              doc={doc}
              page={number}
              zoom={zoom}
              locale={locale}
            />
          ))
        ) : loading ? (
          <p role="status">{fa ? "در حال بارگذاری PDF…" : "Loading PDF…"}</p>
        ) : null}
      </div>
      <section className="content-card glass-panel module-section">
        <h2>{fa ? "نشانک و یادداشت صفحه" : "Page bookmark and note"}</h2>
        <button
          className="secondary-button"
          type="button"
          disabled={busy || !doc}
          onClick={() => void act("bookmark")}
        >
          {bookmarks.includes(page)
            ? fa
              ? "حذف نشانک"
              : "Remove bookmark"
            : fa
              ? "نشانک‌گذاری"
              : "Bookmark page"}
        </button>
        <div className="module-actions">
          {bookmarks.map((number) => (
            <button
              className="text-link"
              type="button"
              key={number}
              onClick={() => {
                setPage(number);
                setNote(notes.find((item) => item.page === number)?.text ?? "");
              }}
            >
              {number}
            </button>
          ))}
        </div>
        <label className="field-label" htmlFor="page-note">
          {fa ? "یادداشت صفحه" : "Page note"} {page}
        </label>
        <textarea
          id="page-note"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          maxLength={4000}
        />
        <button
          className="secondary-button"
          type="button"
          disabled={busy}
          onClick={() => void act("note")}
        >
          {fa ? "ذخیرهٔ یادداشت" : "Save note"}
        </button>
      </section>
    </div>
  );
}
