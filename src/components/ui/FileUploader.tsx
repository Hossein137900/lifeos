"use client";

import { newOperationId } from "@/src/core/ids/operation-id";
import { useRef, useState } from "react";
import type { Locale } from "@/src/i18n/text";
import { useHydrated } from "@/src/components/ui/useHydrated";
import { toast } from "@/src/components/ui/toast";

export type UploadedFile = {
  id: string;
  filename: string;
  mime: string;
  size: number;
  status: string;
  tags: string[];
  createdAt: string;
  version: number;
};
export function FileUploader({
  locale,
  onUploaded,
  accept,
  toastSuccess = true,
}: {
  locale: Locale;
  onUploaded: (file: UploadedFile) => void | Promise<void>;
  accept?: string;
  toastSuccess?: boolean;
}) {
  const fa = locale === "fa";
  const ready = useHydrated();
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const xhrRef = useRef<XMLHttpRequest | null>(null);
  const operationRef = useRef(newOperationId());
  async function upload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) return;
    setBusy(true);
    setError("");
    setProgress(0);
    const form = new FormData();
    form.set("file", file);
    form.set("filename", file.name);
    form.set("operationId", operationRef.current);
    const xhr = new XMLHttpRequest();
    xhrRef.current = xhr;
    xhr.open("POST", "/api/files");
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable)
        setProgress(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onerror = () => {
      const message = fa ? "آپلود فایل انجام نشد. اتصال را بررسی کنید." : "Could not upload the file. Check your connection.";
      setError(message);
      toast.error(message);
      setBusy(false);
    };
    xhr.onabort = () => {
      const message = fa ? "آپلود فایل لغو شد." : "File upload cancelled.";
      setError(message);
      toast.warning(message);
      setBusy(false);
    };
    xhr.onload = () => {
      void (async () => {
        let uploaded = false;
        try {
          if (xhr.status < 200 || xhr.status >= 300)
            throw new Error(
              JSON.parse(xhr.responseText).error || "UPLOAD_FAILED",
            );
          const item: UploadedFile = JSON.parse(xhr.responseText);
          uploaded = true;
          await onUploaded(item);
          if (toastSuccess) toast.success(fa ? "فایل آپلود شد." : "File uploaded.");
          setFile(null);
          setProgress(0);
          operationRef.current = newOperationId();
          const input = document.getElementById(
            "private-file-picker",
          ) as HTMLInputElement | null;
          if (input) input.value = "";
        } catch (reason) {
          setError(reason instanceof Error ? reason.message : "UPLOAD_FAILED");
          const message = fa ? "آپلود یا ثبت فایل کامل نشد." : "File upload or registration did not finish.";
          if (!uploaded || toastSuccess) {
            if (xhr.status >= 400 && xhr.status < 500) toast.warning(message);
            else toast.error(message);
          }
        } finally {
          setBusy(false);
          xhrRef.current = null;
        }
      })();
    };
    xhr.send(form);
  }
  return (
    <form className="module-form" onSubmit={upload}>
      <label className="field-label" htmlFor="private-file-picker">
        {fa ? "فایل خصوصی" : "Private file"}
      </label>
      <input
        id="private-file-picker"
        type="file"
        disabled={!ready}
        accept={accept || ".pdf,image/png,image/jpeg,audio/*,text/plain"}
        onChange={(event) => {
          setFile(event.target.files?.[0] ?? null);
          operationRef.current = newOperationId();
        }}
      />
      <small>
        {fa
          ? "حداکثر ۲۵ مگابایت برای هر فایل و ۲۰۰ مگابایت برای هر حساب."
          : "25 MB per file and 200 MB per account."}
      </small>
      {busy && (
        <progress
          max={100}
          value={progress}
          aria-label={fa ? "پیشرفت آپلود" : "Upload progress"}
        >
          {progress}%
        </progress>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="module-actions">
        <button
          className="primary-button"
          type="submit"
          disabled={!file || busy}
        >
          {fa ? "آپلود" : "Upload"}
        </button>
        {busy && (
          <button
            className="secondary-button"
            type="button"
            onClick={() => xhrRef.current?.abort()}
          >
            {fa ? "لغو" : "Cancel"}
          </button>
        )}
      </div>
    </form>
  );
}
