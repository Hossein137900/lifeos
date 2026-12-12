"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Locale } from "@/src/i18n/text";

function safeNoteUrl(raw: string): string {
  const url = raw.trim();
  if (!url || /[\u0000-\u001f\u007f\\]/.test(url)) return "";
  if (/^https?:\/\//i.test(url) || /^mailto:/i.test(url)) return url;
  if (url.startsWith("/") && !url.startsWith("//")) return url;
  if (url.startsWith("#")) return url;
  return "";
}

export default function SafeMarkdownPreview({ body, locale }: { body: string; locale: Locale }) {
  return <ReactMarkdown
    remarkPlugins={[remarkGfm]}
    skipHtml
    urlTransform={safeNoteUrl}
    components={{
      a: ({ href, children }) => href
        ? <a href={href} target="_blank" rel="noopener noreferrer nofollow">{children}</a>
        : <span>{children}</span>,
      img: ({ alt }) => <span>{alt || (locale === "fa" ? "[تصویر]" : "[image]")}</span>,
    }}
  >{body}</ReactMarkdown>;
}
