"use client";

import { toastFetch } from "@/src/components/ui/toast";


import { GlassSelect } from "@/src/components/ui/GlassSelect";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Locale } from "@/src/i18n/text";
import { csvCollections } from "@/src/core/account/portability-list";

type Preview = {
  version: number;
  counts: Record<string, number>;
  fileCount: number;
  fileBytes: number;
  canRestore: boolean;
  reconnectIntegrations: boolean;
};

export function DataPortability({
  locale,
  email,
}: {
  locale: Locale;
  email: string;
}) {
  const fa = locale === "fa";
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  const [collection, setCollection] = useState<string>(csvCollections[0]);

  async function send(action: "preview" | "restore") {
    if (!file) return;
    setBusy(true);
    setError("");
    setResult("");
    try {
      const response = await toastFetch(`/api/account/backup?action=${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: file,
      });
      const body = (await response.json()) as Preview & { error?: string };
      if (!response.ok) throw new Error(body.error || "BACKUP_FAILED");
      if (action === "preview") setPreview(body);
      else {
        setPreview(null);
        setFile(null);
        setConfirm("");
        setResult(
          fa
            ? "داده‌ها بازگردانی شدند. برای مشاهدهٔ آن‌ها صفحه را تازه می‌کنیم."
            : "Data restored. Refreshing the page.",
        );
        router.refresh();
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "BACKUP_FAILED");
    } finally {
      setBusy(false);
    }
  }
  const records = preview
    ? Object.values(preview.counts).reduce((sum, count) => sum + count, 0)
    : 0;
  return (
    <section className="content-card glass-panel">
      <div className="section-heading">
        <div>
          <span className="section-kicker">05 / {fa ? "داده‌ها" : "Data"}</span>
          <h2>{fa ? "خروجی و بازگردانی" : "Export and restore"}</h2>
        </div>
      </div>
      <p>
        {fa
          ? "نسخهٔ JSON شامل داده‌ها، روابط و محتوای فایل‌های خصوصی است. کلیدهای اتصال و نشست‌ها در خروجی نیستند."
          : "The JSON backup includes data, relationships and private file contents. Connection keys and sessions are excluded."}
      </p>
      <div className="form-actions">
        <a
          className="secondary-button"
          href="/api/account/backup?format=json"
          download
        >
          {fa ? "دریافت نسخهٔ کامل JSON" : "Download full JSON backup"}
        </a>
      </div>
      <div className="form-actions">
        <label>
          {fa ? "جدول CSV" : "CSV table"}{" "}
          <GlassSelect
            value={collection}
            onChange={(event) => setCollection(event.target.value)}
          >
            {csvCollections.map((name) => (
              <option value={name} key={name}>
                {name}
              </option>
            ))}
          </GlassSelect>
        </label>
        <a
          className="secondary-button"
          href={`/api/account/backup?format=csv&collection=${collection}`}
          download
        >
          {fa ? "دریافت CSV" : "Download CSV"}
        </a>
      </div>
      <hr />
      <p>
        {fa
          ? "بازگردانی فقط برای حساب بدون داده انجام می‌شود. فایل JSON را انتخاب کنید و پیش‌نمایش بگیرید."
          : "Restore works only in an empty account. Choose a JSON backup and preview it first."}
      </p>
      <label>
        {fa ? "فایل پشتیبان JSON" : "JSON backup file"}
        <input
          type="file"
          accept=".json,application/json"
          onChange={(event) => {
            setFile(event.target.files?.[0] ?? null);
            setPreview(null);
            setConfirm("");
            setError("");
          }}
        />
      </label>
      <div className="form-actions">
        <button
          type="button"
          className="secondary-button"
          disabled={!file || busy}
          onClick={() => void send("preview")}
        >
          {busy
            ? fa
              ? "در حال بررسی…"
              : "Checking…"
            : fa
              ? "پیش‌نمایش بازگردانی"
              : "Preview restore"}
        </button>
      </div>
      {preview && (
        <div role="status" className="form-stack">
          <p>
            {fa
              ? `${records} سند و ${preview.fileCount} فایل، به حجم ${preview.fileBytes} بایت`
              : `${records} records and ${preview.fileCount} files (${preview.fileBytes} bytes)`}
          </p>
          <p>
            {preview.canRestore
              ? fa
                ? "حساب آمادهٔ بازگردانی است."
                : "Account is ready for restore."
              : fa
                ? "این حساب داده دارد. بازگردانی فقط در حساب خالی ممکن است."
                : "This account has data. Restore requires an empty account."}
          </p>
          <p>
            {fa
              ? "پس از بازگردانی، اتصال‌های بیرونی را دوباره تنظیم کنید."
              : "Reconnect external integrations after restore."}
          </p>
          {preview.canRestore && (
            <>
              <label>
                {fa
                  ? "برای تأیید، ایمیل حساب مقصد را وارد کنید"
                  : "Enter the destination account email to confirm"}
                <input
                  type="email"
                  dir="ltr"
                  autoComplete="off"
                  value={confirm}
                  onChange={(event) => setConfirm(event.target.value)}
                  placeholder={email}
                />
              </label>
              <button
                type="button"
                className="secondary-button"
                disabled={busy || confirm !== email}
                onClick={() => void send("restore")}
              >
                {fa ? "بازگردانی داده‌ها" : "Restore data"}
              </button>
            </>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      {result && <p role="status">{result}</p>}
    </section>
  );
}
