import type { Locale } from "@/src/i18n/text";

export type ToastKind = "success" | "error" | "warning";
export type ToastDetail = { id: number; kind: ToastKind; message: string };
export const toastEventName = "lifeos:toast";

let nextToastId = 0;

export function showToast(kind: ToastKind, message: string) {
  if (typeof window === "undefined") return;
  const detail: ToastDetail = { id: ++nextToastId, kind, message };
  window.dispatchEvent(new CustomEvent<ToastDetail>(toastEventName, { detail }));
}

export const toast = {
  success: (message: string) => showToast("success", message),
  error: (message: string) => showToast("error", message),
  warning: (message: string) => showToast("warning", message),
};

type LocalText = Record<Locale, string>;
export type MutationFeedback = { success: LocalText; failure: LocalText };

function custom(successFa: string, successEn: string, failureFa: string, failureEn: string): MutationFeedback {
  return { success: { fa: successFa, en: successEn }, failure: { fa: failureFa, en: failureEn } };
}

function resource(fa: string, en: string, deleting: boolean): MutationFeedback {
  return deleting
    ? custom(`${fa} حذف شد.`, `${en} deleted.`, `حذف ${fa} انجام نشد.`, `Could not delete ${en.toLowerCase()}.`)
    : custom(`${fa} ثبت شد.`, `${en} saved.`, `ثبت ${fa} انجام نشد.`, `Could not save ${en.toLowerCase()}.`);
}

function requestAction(body: BodyInit | null | undefined): string | null {
  if (typeof body !== "string") return null;
  try {
    const parsed: unknown = JSON.parse(body);
    return parsed && typeof parsed === "object" && "action" in parsed && typeof parsed.action === "string"
      ? parsed.action : null;
  } catch { return null; }
}

const rootResources: Record<string, [string, string]> = {
  tasks: ["کار", "Task"], goals: ["هدف", "Goal"], projects: ["پروژه", "Project"],
  notes: ["یادداشت", "Note"], bookmarks: ["لینک", "Link"], collections: ["مجموعه", "Collection"],
  files: ["فایل", "File"], books: ["کتاب", "Book"], habits: ["عادت", "Habit"],
  routines: ["روتین", "Routine"], reminders: ["یادآور", "Reminder"],
  shopping: ["فهرست خرید", "Shopping list"], obligations: ["تعهد", "Obligation"],
  themes: ["تم", "Theme"], modes: ["حالت", "Mode"], automations: ["قانون خودکار", "Automation rule"],
  links: ["ارتباط", "Link"], inbox: ["مورد اینباکس", "Inbox item"],
  focus: ["جلسهٔ تمرکز", "Focus session"], "api-widgets": ["ویجت", "Widget"],
};

export function mutationFeedback(url: URL, method: string, body?: BodyInit | null): MutationFeedback | null {
  const path = url.pathname;
  const action = requestAction(body);
  const deleting = method === "DELETE" || (method === "PATCH" && action === "delete");
  if (method !== "POST" && !deleting) return null;
  if (path === "/api/automations/preview" || path === "/api/bookmarks/metadata" ||
    /\/preview$/.test(path) || path.startsWith("/api/auth/") || path.startsWith("/api/sync/")) return null;

  if (path === "/api/account/backup") return url.searchParams.get("action") === "restore"
    ? custom("نسخهٔ پشتیبان بازیابی شد.", "Backup restored.", "بازیابی نسخهٔ پشتیبان انجام نشد.", "Could not restore the backup.") : null;
  // Push unsubscribe also runs during sign-out and account deletion; its UI reports user actions explicitly.
  if (path === "/api/push/subscriptions") return null;
  if (path === "/api/reminders" && method === "POST") return resource("یادآور", "Reminder", false);
  if (/^\/api\/reminders\/[^/]+$/.test(path) && deleting) return custom(
    "یادآور لغو شد.", "Reminder cancelled.", "لغو یادآور انجام نشد.", "Could not cancel the reminder.");
  if (/^\/api\/notes\/[^/]+\/tasks$/.test(path)) return resource("کار از یادداشت", "Task from note", false);
  if (/^\/api\/inbox\/[^/]+\/convert$/.test(path)) return custom(
    "مورد اینباکس تبدیل شد.", "Inbox item converted.", "تبدیل مورد اینباکس انجام نشد.", "Could not convert the inbox item.");
  if (/^\/api\/goals\/[^/]+\/progress$/.test(path)) return resource("پیشرفت هدف", "Goal progress", false);
  if (/^\/api\/goals\/[^/]+\/plan$/.test(path)) return custom(
    "گام‌های هدف ذخیره شدند.", "Goal steps saved.", "گام‌های هدف ذخیره نشدند.", "Could not save goal steps.");
  if (/^\/api\/books\/[^/]+\/pages$/.test(path)) {
    if (action === "unbookmark") return custom("نشانک صفحه برداشته شد.", "Page bookmark removed.",
      "برداشتن نشانک انجام نشد.", "Could not remove the page bookmark.");
    return action === "note" ? resource("یادداشت صفحه", "Page note", false)
      : resource("نشانک صفحه", "Page bookmark", false);
  }
  if (/^\/api\/books\/[^/]+\/sessions$/.test(path)) return action === "finish"
    ? custom("جلسهٔ مطالعه پایان یافت.", "Reading session finished.", "پایان جلسهٔ مطالعه ثبت نشد.", "Could not finish the reading session.")
    : custom("جلسهٔ مطالعه آغاز شد.", "Reading session started.", "شروع جلسهٔ مطالعه ثبت نشد.", "Could not start the reading session.");
  if (/^\/api\/shopping\/items\/[^/]+\/move$/.test(path)) return custom(
    "خواسته به فهرست خرید منتقل شد.", "Wish moved to the shopping list.",
    "انتقال خواسته انجام نشد.", "Could not move the wish.");
  if (/^\/api\/shopping\/items\/[^/]+\/receipt$/.test(path)) return resource("رسید خرید", "Purchase receipt", false);
  if (/^\/api\/shopping\/[^/]+\/items$/.test(path)) return resource("قلم خرید", "Shopping item", false);
  if (/^\/api\/collections\/[^/]+\/records$/.test(path)) return resource("رکورد", "Record", false);
  if (/^\/api\/finance\/transactions\/[^/]+\/reverse$/.test(path)) return resource("سند برگشت", "Reversal entry", false);
  if (path === "/api/finance/accounts") return resource("حساب مالی", "Financial account", false);
  if (path === "/api/finance/budgets") return resource("بودجه", "Budget", false);
  if (path === "/api/finance/transactions") return resource("سند مالی", "Transaction", false);
  if (/^\/api\/obligations\/occurrences\/[^/]+\/payments$/.test(path)) return resource("پرداخت", "Payment", false);
  if (/^\/api\/obligations\/payments\/[^/]+\/receipt$/.test(path)) return resource("رسید پرداخت", "Payment receipt", false);
  if (path === "/api/market/alerts") return resource("هشدار بازار", "Market alert", false);
  if (path === "/api/assets/instruments") return resource("دارایی", "Asset", false);
  if (path === "/api/assets/trades") return resource("معامله", "Trade", false);
  if (/^\/api\/assets\/trades\/[^/]+\/receipt$/.test(path)) return resource("رسید معامله", "Trade receipt", false);
  if (/^\/api\/assets\/trades\/[^/]+\/settlements$/.test(path)) return resource("تسویهٔ معامله", "Trade settlement", false);
  if (path === "/api/calendar/events") return resource("رویداد", "Event", false);
  if (/^\/api\/calendar\/events\/[^/]+$/.test(path) && deleting) return resource("رویداد", "Event", true);
  if (path === "/api/weather/locations") return resource("شهر", "City", false);
  if (path === "/api/audio/tracks") return resource("فایل صوتی", "Audio track", false);
  if (path === "/api/audio/playlists") return resource("فهرست پخش", "Playlist", false);
  if (path === "/api/modes/schedules") return resource("زمان‌بندی حالت", "Mode schedule", false);
  if (/^\/api\/modes\/schedules\/[^/]+$/.test(path) && deleting) return resource("زمان‌بندی حالت", "Mode schedule", true);
  if (/^\/api\/automations\/retry\/[^/]+$/.test(path)) return custom(
    "درخواست اجرای دوباره ثبت شد.", "Retry requested.", "اجرای دوباره درخواست نشد.", "Could not request a retry.");
  if (/^\/api\/weather\/locations\/[^/]+$/.test(path) && deleting) return resource("شهر", "City", true);

  const match = /^\/api\/([^/]+)(?:\/[^/]+)?$/.exec(path);
  const names = match && rootResources[match[1]];
  return names ? resource(names[0], names[1], deleting) : null;
}

function failureMessage(feedback: MutationFeedback, locale: Locale, status?: number): string {
  const base = feedback.failure[locale];
  if (status === 409 || status === 412) return `${base} ${locale === "fa"
    ? "اطلاعات تغییر کرده است؛ صفحه را تازه‌سازی کنید." : "This item changed. Refresh the page."}`;
  if (status === 400 || status === 422) return `${base} ${locale === "fa"
    ? "مقدارهای واردشده را بررسی کنید." : "Check the entered values."}`;
  if (status === 404) return `${base} ${locale === "fa"
    ? "مورد پیدا نشد؛ فهرست را تازه‌سازی کنید." : "The item was not found. Refresh the list."}`;
  if (status === 429) return `${base} ${locale === "fa"
    ? "کمی بعد دوباره تلاش کنید." : "Try again in a moment."}`;
  return base;
}

type ToastFetchOptions = RequestInit & { toastSuccess?: boolean };

export async function toastFetch(input: RequestInfo | URL, init?: ToastFetchOptions): Promise<Response> {
  const { toastSuccess = true, ...requestInit } = init ?? {};
  const method = (requestInit.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  const url = new URL(input instanceof Request ? input.url : String(input),
    typeof window === "undefined" ? "http://localhost" : window.location.href);
  const feedback = mutationFeedback(url, method, requestInit.body);
  if (!feedback) return fetch(input, requestInit);
  const locale: Locale = typeof document !== "undefined" && document.documentElement.lang === "en" ? "en" : "fa";
  try {
    const response = await fetch(input, requestInit);
    if (response.ok) {
      if (toastSuccess) toast.success(feedback.success[locale]);
    } else {
      showToast([400, 404, 409, 412, 422, 429].includes(response.status) ? "warning" : "error",
        failureMessage(feedback, locale, response.status));
    }
    return response;
  } catch (reason) {
    if (!(reason instanceof DOMException && reason.name === "AbortError"))
      toast.error(`${failureMessage(feedback, locale)} ${locale === "fa" ? "اتصال را بررسی کنید." : "Check your connection."}`);
    throw reason;
  }
}
