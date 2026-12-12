"use client";

import { toastFetch } from "@/src/components/ui/toast";


import { GlassSelect } from "@/src/components/ui/GlassSelect";
import { newOperationId } from "@/src/core/ids/operation-id";
import Link from "next/link";
import { useState } from "react";
import type { Locale } from "@/src/i18n/text";
import { FileUploader, type UploadedFile } from "./FileUploader";
import { useHydrated } from "./useHydrated";

type Book = {
  id: string;
  title: string;
  category: string;
  currentPage: number;
  readPage: number;
  pageCount: number | null;
  fileId: string;
};
export function LibraryBoard({
  locale,
  initialBooks,
  initialFiles,
  goals,
}: {
  locale: Locale;
  initialBooks: Book[];
  initialFiles: UploadedFile[];
  goals: { id: string; title: string }[];
}) {
  const fa = locale === "fa";
  const ready = useHydrated();
  const [books, setBooks] = useState(initialBooks);
  const [files, setFiles] = useState(initialFiles);
  const [fileId, setFileId] = useState(initialFiles[0]?.id ?? "");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("");
  const [goalId, setGoalId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function add(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await toastFetch("/api/books", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileId,
          title,
          category,
          goalId: goalId || null,
          operationId: newOperationId(),
        }),
      });
      if (!response.ok)
        throw new Error((await response.json()).error ?? "BOOK_CREATE_FAILED");
      const created: { value: Book } = await response.json();
      setBooks((current) => [created.value, ...current]);
      setTitle("");
      setCategory("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "BOOK_CREATE_FAILED");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="page-stack">
      <section className="content-card glass-panel module-section">
        <h2>{fa ? "افزودن PDF خصوصی" : "Upload a private PDF"}</h2>
        <FileUploader
          locale={locale}
          accept="application/pdf,.pdf"
          onUploaded={(file) => {
            if (file.mime === "application/pdf") {
              setFiles((current) => [file, ...current]);
              setFileId(file.id);
            }
          }}
        />
        <p>
          {fa
            ? "فایل تا ۲۵ مگابایت؛ فقط خودتان به آن دسترسی دارید."
            : "Up to 25 MB; only your account can access it."}
        </p>
      </section>
      <section className="content-card glass-panel module-section">
        <h2>{fa ? "ساخت کتاب" : "Add book"}</h2>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <form className="module-form" onSubmit={add}>
          <label className="field-label" htmlFor="book-file">
            {fa ? "فایل PDF" : "PDF file"}
          </label>
          <GlassSelect
            id="book-file"
            value={fileId}
            required
            disabled={!ready || busy}
            onChange={(event) => setFileId(event.target.value)}
          >
            <option value="">{fa ? "انتخاب فایل" : "Select a file"}</option>
            {files
              .filter(
                (file) =>
                  file.mime === "application/pdf" &&
                  !books.some((book) => book.fileId === file.id),
              )
              .map((file) => (
                <option value={file.id} key={file.id}>
                  {file.filename}
                </option>
              ))}
          </GlassSelect>
          <label className="field-label" htmlFor="book-title">
            {fa ? "عنوان" : "Title"}
          </label>
          <input
            id="book-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            required
            maxLength={160}
            disabled={!ready || busy}
          />
          <label className="field-label" htmlFor="book-category">
            {fa ? "دسته" : "Category"}
          </label>
          <input
            id="book-category"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            maxLength={80}
            disabled={!ready || busy}
          />
          <label className="field-label" htmlFor="book-goal">{fa ? "هدف مرتبط" : "Related goal"}</label>
          <GlassSelect id="book-goal" value={goalId} disabled={!ready || busy} onChange={(event) => setGoalId(event.target.value)}>
            <option value="">{fa ? "بدون هدف" : "No goal"}</option>
            {goals.map((goal) => <option value={goal.id} key={goal.id}>{goal.title}</option>)}
          </GlassSelect>
          <button
            className="primary-button"
            type="submit"
            disabled={!ready || busy || !fileId || title.trim().length < 2}
          >
            {fa ? "افزودن" : "Add"}
          </button>
        </form>
      </section>
      <section className="content-card glass-panel module-section">
        <h2>{fa ? "کتاب‌ها" : "Books"}</h2>
        {books.length ? (
          <div className="item-list">
            {books.map((book) => (
              <Link
                className="list-row"
                key={book.id}
                href={`/${locale}/library/${book.id}`}
              >
                <span className="row-main">
                  <strong>{book.title}</strong>
                  <small>
                    {book.category || (fa ? "بدون دسته" : "Uncategorized")} ·{" "}
                    {fa ? "صفحهٔ خوانده‌شده" : "Read through page"}{" "}
                    {book.readPage}
                    {book.pageCount ? ` / ${book.pageCount}` : ""}
                  </small>
                </span>
                <span>↗</span>
              </Link>
            ))}
          </div>
        ) : (
          <p className="empty-message">
            {fa ? "هنوز کتابی ندارید." : "No books yet."}
          </p>
        )}
      </section>
    </div>
  );
}
