"use client";


import { GlassSelect } from "@/src/components/ui/GlassSelect";
import { GlassDateInput } from "@/src/components/ui/GlassTemporalInput";
import { useState } from "react";
import type { Locale } from "@/src/i18n/text";
import { useHydrated } from "@/src/components/ui/useHydrated";

type Account = { id: string; name: string; currency: string };
type Report = { accountId: string; accountName: string; currency: string; timezone: string;
  start: string; end: string; openingBalance: string; closingBalance: string; netChange: string;
  totals: Record<"income" | "expense" | "transferIn" | "transferOut" | "assetPurchases" |
    "assetSales" | "loanPrincipal" | "loanReceipts", string>;
  categories: { name: string; amount: string }[];
  days: { date: string; income: string; expense: string; net: string }[] };

const totalLabels = {
  income: { fa: "درآمد مصرفی", en: "Income" },
  expense: { fa: "هزینهٔ مصرفی", en: "Expenses" },
  transferIn: { fa: "انتقال ورودی", en: "Transfers in" },
  transferOut: { fa: "انتقال خروجی", en: "Transfers out" },
  assetPurchases: { fa: "خرید دارایی", en: "Asset purchases" },
  assetSales: { fa: "فروش دارایی", en: "Asset sales" },
  loanPrincipal: { fa: "اصل قرض/قسط", en: "Loan principal" },
  loanReceipts: { fa: "دریافت اصل طلب", en: "Loan receipts" },
} as const;

export function FinanceReport({ locale, accounts, today }: { locale: Locale; accounts: Account[]; today: string }) {
  const fa = locale === "fa";
  const ready = useHydrated();
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const [start, setStart] = useState(today.slice(0, 8) + "01");
  const [end, setEnd] = useState(today);
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const accountId = selectedAccountId || accounts[0]?.id || "";
  async function load(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accountId) return;
    setBusy(true); setError(""); setReport(null);
    try {
      const query = new URLSearchParams({ accountId, start, end });
      const response = await fetch(`/api/finance/report?${query}`, { cache: "no-store" });
      if (!response.ok) throw new Error((await response.json()).error || "REPORT_FAILED");
      setReport(await response.json());
    } catch (reason) { setError(reason instanceof Error ? reason.message : "REPORT_FAILED"); }
    finally { setBusy(false); }
  }
  const maxCategory = Math.max(0, ...((report?.categories ?? []).map((item) => Number(item.amount))));
  return <section className="content-card glass-panel module-section">
    <h2>{fa ? "گزارش دوره‌ای حساب" : "Account period report"}</h2>
    <p>{fa ? "هر گزارش فقط یک حساب و ارز آن را نشان می‌دهد. مرز روزها بر اساس منطقهٔ زمانی حساب شماست."
      : "Each report covers one account in its native currency. Date boundaries use your account timezone."}</p>
    <form className="module-form" onSubmit={load}>
      <label className="field-label" htmlFor="finance-report-account">{fa ? "حساب" : "Account"}</label>
      <GlassSelect id="finance-report-account" value={accountId} disabled={!ready || busy || !accounts.length}
        onChange={(event) => { setSelectedAccountId(event.target.value); setReport(null); }}>
        {!accounts.length && <option value="">{fa ? "ابتدا حساب بسازید" : "Create an account first"}</option>}
        {accounts.map((item) => <option value={item.id} key={item.id}>{item.name} ({item.currency})</option>)}
      </GlassSelect>
      <div className="module-grid-two"><div>
        <label className="field-label" htmlFor="finance-report-start">{fa ? "از تاریخ" : "From date"}</label>
        <GlassDateInput id="finance-report-start" type="date" value={start} disabled={!ready || busy}
          onChange={(event) => { setStart(event.target.value); setReport(null); }} required />
      </div><div>
        <label className="field-label" htmlFor="finance-report-end">{fa ? "تا تاریخ" : "Through date"}</label>
        <GlassDateInput id="finance-report-end" type="date" value={end} disabled={!ready || busy}
          onChange={(event) => { setEnd(event.target.value); setReport(null); }} required />
      </div></div>
      <button className="primary-button" type="submit" disabled={!ready || busy || !accountId || end < start}>
        {busy ? fa ? "در حال محاسبه..." : "Calculating..." : fa ? "نمایش گزارش" : "Show report"}</button>
    </form>
    {error && <p className="form-error" role="alert">{fa ? `خطا: ${error}` : `Error: ${error}`}</p>}
    {report && <div className="page-stack" aria-live="polite">
      <p>{report.accountName} · <bdi>{report.currency}</bdi> · {report.start} – {report.end} · {report.timezone}</p>
      <div className="item-list">
        {([
          [fa ? "ماندهٔ آغاز بازه" : "Opening balance", report.openingBalance],
          [fa ? "تغییر خالص نقدی" : "Net cash change", report.netChange],
          [fa ? "ماندهٔ پایان بازه" : "Closing balance", report.closingBalance],
          ...Object.entries(totalLabels).map(([key, label]) => [label[locale], report.totals[key as keyof Report["totals"]]]),
        ] as [string, string][]).map(([label, amount]) =>
          <div className="list-row" key={label}><span>{label}</span><bdi>{amount} {report.currency}</bdi></div>)}
      </div>
      <h3>{fa ? "هزینه‌ها بر پایهٔ دسته" : "Expenses by category"}</h3>
      {report.categories.length ? <div className="report-bars">{report.categories.map((item) => {
        const ratio = maxCategory > 0 ? Math.max(0, Math.min(100,
          Math.round(Number(item.amount) / maxCategory * 100))) : 0;
        return <label key={item.name}><span>{item.name}</span>
          <bdi>{item.amount} {report.currency}</bdi>
          <progress value={ratio} max={100} aria-label={`${item.name}: ${item.amount} ${report.currency}`} />
        </label>;
      })}</div> : <p className="empty-message">{fa ? "هزینه‌ای در این بازه ثبت نشده است." : "No expenses in this period."}</p>}
      <h3>{fa ? "روزهای دارای تراکنش" : "Transaction days"}</h3>
      {report.days.length ? <div className="item-list">{report.days.map((item) =>
        <div className="list-row" key={item.date}><strong>{item.date}</strong>
          <small>{fa ? "درآمد" : "Income"}: <bdi>{item.income} {report.currency}</bdi> · {fa ? "هزینه" : "Expense"}:
            <bdi> {item.expense} {report.currency}</bdi> · {fa ? "تغییر خالص" : "Net"}:
            <bdi> {item.net} {report.currency}</bdi></small></div>)}</div>
        : <p className="empty-message">{fa ? "تراکنشی در این بازه ثبت نشده است." : "No transactions in this period."}</p>}
    </div>}
  </section>;
}
