"use client";

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { Locale } from "@/src/i18n/text";

export function FilePdfPreview({ src, locale }: { src: string; locale: Locale }) {
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fa = locale === "fa";

  useEffect(() => {
    let active = true;
    let task: ReturnType<(typeof import("pdfjs-dist"))["getDocument"]> | null = null;
    void (async () => {
      try {
        const pdfjs = await import("pdfjs-dist");
        if (!active) return;
        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          "pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url,
        ).toString();
        task = pdfjs.getDocument({ url: src, withCredentials: true });
        const loaded = await task.promise;
        if (!active) return;
        setDocument(loaded);
        setPageCount(loaded.numPages);
        setLoading(false);
      } catch {
        if (active) {
          setLoading(false);
          setError(fa ? "پیش‌نمایش PDF بارگذاری نشد. فایل را دریافت کنید یا دوباره تلاش کنید." :
            "Could not load the PDF preview. Download the file or try again.");
        }
      }
    })();
    return () => { active = false; void task?.destroy(); };
  }, [src, fa]);

  useEffect(() => {
    if (!document) return;
    let active = true;
    let cancelRender: (() => void) | null = null;
    void (async () => {
      try {
        const pdfPage = await document.getPage(page);
        const canvas = canvasRef.current;
        if (!active || !canvas) return;
        const natural = pdfPage.getViewport({ scale: 1 });
        const available = Math.max(240, (containerRef.current?.clientWidth || natural.width) - 24);
        const viewport = pdfPage.getViewport({ scale: Math.min(1.5, available / natural.width) });
        const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.floor(viewport.width * pixelRatio);
        canvas.height = Math.floor(viewport.height * pixelRatio);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("CANVAS_UNAVAILABLE");
        const render = pdfPage.render({ canvas, canvasContext: context, viewport,
          transform: pixelRatio !== 1 ? [pixelRatio, 0, 0, pixelRatio, 0, 0] : undefined });
        cancelRender = () => render.cancel();
        await render.promise;
        pdfPage.cleanup();
        if (active) setError("");
      } catch (reason) {
        if (active && !(reason instanceof Error && reason.name === "RenderingCancelledException"))
          setError(fa ? "نمایش این صفحه ممکن نشد." : "Could not render this page.");
      }
    })();
    return () => { active = false; cancelRender?.(); };
  }, [document, page, fa]);

  return <div className="file-pdf-preview" ref={containerRef}>
    {loading && <p role="status">{fa ? "در حال بارگذاری PDF…" : "Loading PDF…"}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <canvas ref={canvasRef} aria-label={fa ? "پیش‌نمایش PDF" : "PDF preview"} />
    {pageCount > 0 && <div className="module-actions">
      <button className="secondary-button" type="button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>
        {fa ? "صفحهٔ قبل" : "Previous page"}</button>
      <span>{page} / {pageCount}</span>
      <button className="secondary-button" type="button" disabled={page >= pageCount} onClick={() => setPage((value) => value + 1)}>
        {fa ? "صفحهٔ بعد" : "Next page"}</button>
    </div>}
  </div>;
}
