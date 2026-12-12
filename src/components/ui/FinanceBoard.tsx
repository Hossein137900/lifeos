"use client";

import { toastFetch } from "@/src/components/ui/toast";


import { GlassSelect } from "@/src/components/ui/GlassSelect";
import { GlassDateInput } from "@/src/components/ui/GlassTemporalInput";
import { newOperationId } from "@/src/core/ids/operation-id";
import Link from "next/link";
import { useState } from "react";
import type { Locale } from "@/src/i18n/text";
import { FinanceReport } from "@/src/components/ui/FinanceReport";

type Account = {
  id: string;
  name: string;
  currency: string;
  openingBalance: string;
  balance: string;
  version: number;
};
type Transaction = {
  id: string;
  kind: string;
  amount: string;
  currency: string;
  accountId: string;
  destinationAccountId: string | null;
  category: string;
  occurredAt: string;
  sourceRef: string | null;
  reversalRef: string | null;
  reversedAt: string | null;
  reversalReason?: string | null;
  receiptFileId?: string | null;
  version: number;
};
type Budget = {
  id: string;
  category: string;
  currency: string;
  limit: string;
  spent: string;
  periodStart: string;
  periodEnd: string;
};
type Overview = { accounts: Account[]; transactions: Transaction[] };
function currentInstant() {
  return new Date().toISOString();
}
async function postJson(url: string, value: unknown) {
  const response = await toastFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(value),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || "SAVE_FAILED");
  }
  return response.json();
}

export function FinanceBoard({
  locale,
  initial,
  initialBudgets,
  today,
}: {
  locale: Locale;
  initial: Overview;
  initialBudgets: Budget[];
  today: string;
}) {
  const fa = locale === "fa";
  const [overview, setOverview] = useState(initial);
  const [budgets, setBudgets] = useState(initialBudgets);
  const [kind, setKind] = useState<"income" | "expense" | "transfer">(
    "expense",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reversalReasons, setReversalReasons] = useState<Record<string, string>>({});
  async function refresh() {
    const [accounts, budgetData] = await Promise.all([
      toastFetch("/api/finance/accounts", { cache: "no-store" }),
      toastFetch(`/api/finance/budgets?start=${today.slice(0, 8)}01&end=${today}`, {
        cache: "no-store",
      }),
    ]);
    if (!accounts.ok || !budgetData.ok) throw new Error("REFRESH_FAILED");
    setOverview(await accounts.json());
    setBudgets((await budgetData.json()).items);
  }
  async function submitAccount(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      await postJson("/api/finance/accounts", {
        name: data.get("name"),
        currency: data.get("currency"),
        openingBalance: data.get("openingBalance"),
        operationId: newOperationId(),
      });
      await refresh();
      form.reset();
      setNotice(fa ? "حساب ذخیره شد." : "Account saved.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "SAVE_FAILED");
    } finally {
      setBusy(false);
    }
  }
  async function submitTransaction(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      await postJson("/api/finance/transactions", {
        kind,
        amount: data.get("amount"),
        accountId: data.get("accountId"),
        destinationAccountId:
          kind === "transfer" ? data.get("destinationAccountId") : null,
        category: kind === "transfer" ? "transfer" : data.get("category"),
        occurredAt: currentInstant(),
        sourceRef: null,
        operationId: newOperationId(),
      });
      await refresh();
      form.reset();
      setNotice(fa ? "سند مالی ثبت شد." : "Transaction recorded.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "SAVE_FAILED");
    } finally {
      setBusy(false);
    }
  }
  async function submitBudget(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      await postJson("/api/finance/budgets", {
        category: data.get("category"),
        currency: data.get("currency"),
        limit: data.get("limit"),
        periodStart: data.get("periodStart"),
        periodEnd: data.get("periodEnd"),
        operationId: newOperationId(),
      });
      await refresh();
      form.reset();
      setNotice(fa ? "بودجه ذخیره شد." : "Budget saved.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "SAVE_FAILED");
    } finally {
      setBusy(false);
    }
  }
  async function reverse(item: Transaction) {
    const reason = reversalReasons[item.id]?.trim();
    if (!reason || reason.length < 3) {
      setError(fa ? "دلیل اصلاح را وارد کنید." : "Enter a reason for the correction.");
      return;
    }
    if (!window.confirm(fa ? "اثر این سند دستی از مانده و بودجه برداشته شود؟" :
      "Reverse this manual transaction in balances and budgets?")) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await postJson(`/api/finance/transactions/${item.id}/reverse`, { reason,
        expectedVersion: item.version, operationId: newOperationId() });
      await refresh();
      setNotice(fa ? "سند برگشت ثبت شد." : "Reversal recorded.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "REVERSAL_FAILED"); }
    finally { setBusy(false); }
  }
  return (
    <div className="page-stack">
      {error && (
        <p className="form-error" role="alert">
          {fa ? `خطا: ${error}` : `Error: ${error}`}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      <section className="content-card glass-panel module-section">
        <h2>{fa ? "حساب‌ها" : "Accounts"}</h2>
        {overview.accounts.length ? (
          <div className="item-list">
            {overview.accounts.map((item) => (
              <div className="list-row" key={item.id} id={`transaction-${item.id}`}>
                <span className="row-main">
                  <strong>{item.name}</strong>
                  <small>
                    {fa ? "مانده" : "Balance"}:{" "}
                    <bdi>
                      {item.balance} {item.currency}
                    </bdi>
                  </small>
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="empty-message">
            {fa
              ? "ابتدا یک حساب دستی بسازید."
              : "Create a manual account to begin."}
          </p>
        )}
        <h3>{fa ? "حساب جدید" : "New account"}</h3>
        <form className="module-form" onSubmit={submitAccount}>
          <label className="field-label" htmlFor="finance-account-name">
            {fa ? "نام حساب" : "Account name"}
          </label>
          <input
            id="finance-account-name"
            name="name"
            minLength={2}
            maxLength={80}
            required
          />
          <div className="module-grid-two">
            <div>
              <label className="field-label" htmlFor="finance-currency">
                {fa ? "ارز" : "Currency"}
              </label>
              <GlassSelect id="finance-currency" name="currency" defaultValue="IRT">
                <option value="IRT">{fa ? "تومان" : "Toman (IRT)"}</option>
                <option value="IRR">{fa ? "ریال" : "Rial (IRR)"}</option>
                <option value="USD">USD</option>
                <option value="EUR">EUR</option>
              </GlassSelect>
            </div>
            <div>
              <label className="field-label" htmlFor="finance-opening">
                {fa ? "ماندهٔ آغازین" : "Opening balance"}
              </label>
              <input
                id="finance-opening"
                name="openingBalance"
                type="text"
                inputMode="decimal"
                defaultValue="0"
                required
              />
            </div>
          </div>
          <button className="primary-button" type="submit" disabled={busy}>
            {fa ? "افزودن حساب" : "Add account"}
          </button>
        </form>
      </section>
      <section className="content-card glass-panel module-section">
        <h2>{fa ? "ثبت سند" : "Record transaction"}</h2>
        <form className="module-form" onSubmit={submitTransaction}>
          <label className="field-label" htmlFor="finance-kind">
            {fa ? "نوع" : "Type"}
          </label>
          <GlassSelect
            id="finance-kind"
            value={kind}
            onChange={(event) => setKind(event.target.value as typeof kind)}
          >
            <option value="expense">{fa ? "هزینه" : "Expense"}</option>
            <option value="income">{fa ? "درآمد" : "Income"}</option>
            <option value="transfer">{fa ? "انتقال" : "Transfer"}</option>
          </GlassSelect>
          <label className="field-label" htmlFor="finance-account">
            {fa ? "حساب مبدأ" : "Source account"}
          </label>
          <GlassSelect id="finance-account" name="accountId" required>
            <option value="">{fa ? "انتخاب حساب" : "Choose account"}</option>
            {overview.accounts.map((item) => (
              <option value={item.id} key={item.id}>
                {item.name} ({item.currency})
              </option>
            ))}
          </GlassSelect>
          {kind === "transfer" && (
            <>
              <label className="field-label" htmlFor="finance-destination">
                {fa
                  ? "حساب مقصد، با همان ارز"
                  : "Destination account, same currency"}
              </label>
              <GlassSelect
                id="finance-destination"
                name="destinationAccountId"
                required
              >
                <option value="">
                  {fa ? "انتخاب حساب" : "Choose account"}
                </option>
                {overview.accounts.map((item) => (
                  <option value={item.id} key={item.id}>
                    {item.name} ({item.currency})
                  </option>
                ))}
              </GlassSelect>
            </>
          )}
          {kind !== "transfer" && (
            <>
              <label className="field-label" htmlFor="finance-category">
                {fa ? "دسته" : "Category"}
              </label>
              <input
                id="finance-category"
                name="category"
                required
                maxLength={80}
              />
            </>
          )}
          <label className="field-label" htmlFor="finance-amount">
            {fa ? "مبلغ به ارز حساب" : "Amount in account currency"}
          </label>
          <input
            id="finance-amount"
            name="amount"
            type="text"
            inputMode="decimal"
            required
          />
          <button
            className="primary-button"
            type="submit"
            disabled={busy || !overview.accounts.length}
          >
            {fa ? "ثبت سند" : "Record"}
          </button>
        </form>
        <h3>{fa ? "سندهای اخیر" : "Recent transactions"}</h3>
        {overview.transactions.length ? (
          <div className="item-list">
            {overview.transactions.map((item) => (
              <div className="list-row" key={item.id}>
                <span className="row-main">
                  <strong>{item.category}</strong>
                  <small>
                    {item.kind} ·{" "}
                    {new Intl.DateTimeFormat(fa ? "fa-IR" : "en-US", {
                      dateStyle: "medium",
                    }).format(new Date(item.occurredAt))}
                    {item.reversedAt ? fa ? " · برگشت‌خورده" : " · reversed" : ""}
                  </small>
                  {item.reversalReason && <small>{fa ? "دلیل اصلاح" : "Correction reason"}: {item.reversalReason}</small>}
                </span>
                <bdi>
                  {item.amount} {item.currency}
                </bdi>
                {/^shopping:[a-f0-9]{24}(?::v\d+)?$/i.test(item.sourceRef ?? "") &&
                  <Link className="text-link" href={`/${locale}/shopping#shopping-item-${item.sourceRef!.split(":")[1]}`}>
                    {fa ? "دیدن خرید" : "View purchase"}</Link>}
                {/^trade:[a-f0-9]{24}(?::v\d+)?(?::s[a-f0-9]{24})?$/i.test(item.sourceRef ?? "") &&
                  <Link className="text-link" href={`/${locale}/assets#trade-${item.sourceRef!.split(":")[1]}`}>
                    {fa ? "دیدن معامله" : "View trade"}</Link>}
                {/^payment:[a-f0-9]{24}(?::v\d+)?$/i.test(item.sourceRef ?? "") &&
                  <Link className="text-link" href={`/${locale}/obligations#payment-${item.sourceRef!.split(":")[1]}`}>
                    {fa ? "دیدن پرداخت" : "View payment"}</Link>}
                {item.receiptFileId && <Link className="text-link" href={`/${locale}/files/${item.receiptFileId}`}>
                  {fa ? "دیدن رسید" : "View receipt"}</Link>}
                {!item.sourceRef && !item.reversedAt && ["income", "expense", "transfer"].includes(item.kind) &&
                  <div className="module-actions"><input aria-label={fa ? `دلیل اصلاح ${item.category}` :
                    `Correction reason for ${item.category}`} maxLength={200} placeholder={fa ? "دلیل اصلاح" : "Correction reason"}
                    value={reversalReasons[item.id] ?? ""} onChange={(event) => setReversalReasons((current) =>
                      ({ ...current, [item.id]: event.target.value }))} />
                    <button className="secondary-button" type="button" disabled={busy}
                      onClick={() => void reverse(item)}>{fa ? "برگشت سند" : "Reverse entry"}</button></div>}
              </div>
            ))}
          </div>
        ) : (
          <p className="empty-message">
            {fa ? "هنوز سندی ثبت نشده است." : "No transactions yet."}
          </p>
        )}
      </section>
      <FinanceReport key={overview.transactions[0]?.id ?? "empty"} locale={locale}
        accounts={overview.accounts} today={today} />
      <section className="content-card glass-panel module-section">
        <h2>{fa ? "بودجه" : "Budgets"}</h2>
        <form className="module-form" onSubmit={submitBudget}>
          <label className="field-label" htmlFor="budget-category">
            {fa ? "دستهٔ هزینه" : "Expense category"}
          </label>
          <input id="budget-category" name="category" required maxLength={80} />
          <div className="module-grid-two">
            <div>
              <label className="field-label" htmlFor="budget-currency">
                {fa ? "ارز" : "Currency"}
              </label>
              <GlassSelect id="budget-currency" name="currency" defaultValue="IRT">
                <option value="IRT">IRT</option>
                <option value="IRR">IRR</option>
                <option value="USD">USD</option>
                <option value="EUR">EUR</option>
              </GlassSelect>
            </div>
            <div>
              <label className="field-label" htmlFor="budget-limit">
                {fa ? "سقف" : "Limit"}
              </label>
              <input
                id="budget-limit"
                name="limit"
                type="text"
                inputMode="decimal"
                required
              />
            </div>
          </div>
          <div className="module-grid-two">
            <div>
              <label className="field-label" htmlFor="budget-start">
                {fa ? "شروع" : "Start"}
              </label>
              <GlassDateInput
                id="budget-start"
                name="periodStart"
                type="date"
                defaultValue={today.slice(0, 8) + "01"}
                required
              />
            </div>
            <div>
              <label className="field-label" htmlFor="budget-end">
                {fa ? "پایان" : "End"}
              </label>
              <GlassDateInput
                id="budget-end"
                name="periodEnd"
                type="date"
                defaultValue={today}
                required
              />
            </div>
          </div>
          <button className="primary-button" type="submit" disabled={busy}>
            {fa ? "ذخیرهٔ بودجه" : "Save budget"}
          </button>
        </form>
        {budgets.length ? (
          <div className="item-list">
            {budgets.map((item) => (
              <div className="list-row" key={item.id}>
                <span className="row-main">
                  <strong>{item.category}</strong>
                  <small>
                    {item.periodStart} – {item.periodEnd}
                  </small>
                </span>
                <bdi>
                  {item.spent} / {item.limit} {item.currency}
                </bdi>
              </div>
            ))}
          </div>
        ) : (
          <p className="empty-message">
            {fa
              ? "بودجه‌ای برای این دوره ندارید."
              : "No budget for this period."}
          </p>
        )}
      </section>
    </div>
  );
}
