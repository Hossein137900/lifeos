"use client";

import { toastFetch } from "@/src/components/ui/toast";


import { GlassSelect } from "@/src/components/ui/GlassSelect";
import { GlassDateInput } from "@/src/components/ui/GlassTemporalInput";
import { newOperationId } from "@/src/core/ids/operation-id";
import { useState } from "react";
import Link from "next/link";
import type { Locale } from "@/src/i18n/text";
import { useHydrated } from "@/src/components/ui/useHydrated";
import { FileUploader, type UploadedFile } from "@/src/components/ui/FileUploader";
import { dateMinusDays } from "@/src/core/time/local-date";

type Obligation = { id: string; kind: string; title: string; currency: string; amount: string;
  counterparty: string | null; firstDueDate: string; frequency: string; calendar: string;
  monthEndPolicy: string; untilDate: string | null; status: string; version: number };
type Occurrence = { id: string; obligationId: string; dueDate: string; amount: string;
  paidAmount: string; remaining: string; status: string; version: number };
type Payment = { id: string; occurrenceId: string; amount: string; fee: string; interest: string; paidAt: string;
  accountId: string | null; transactionId: string; receiptFileId: string | null;
  voidedAt: string | null; version: number };
type Overview = { obligations: Obligation[]; occurrences: Occurrence[]; payments: Payment[] };
type Account = { id: string; name: string; currency: string };
async function postJson(url: string, method: string, value: unknown) {
  const response = await toastFetch(url, { method, headers: { "Content-Type": "application/json" },
    body: JSON.stringify(value) });
  if (!response.ok) throw new Error((await response.json()).error || "SAVE_FAILED");
  return response.json();
}
export function ObligationsBoard({ locale, initial, accounts, receiptFiles }: { locale: Locale;
  initial: Overview; accounts: Account[]; receiptFiles: UploadedFile[] }) {
  const fa = locale === "fa";
  const ready = useHydrated();
  const [overview, setOverview] = useState(initial);
  const [frequency, setFrequency] = useState<"once" | "monthly">("once");
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [fees, setFees] = useState<Record<string, string>>({});
  const [interests, setInterests] = useState<Record<string, string>>({});
  const [selectedAccounts, setSelectedAccounts] = useState<Record<string, string>>({});
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null);
  const [correctAmounts, setCorrectAmounts] = useState<Record<string, string>>({});
  const [correctFees, setCorrectFees] = useState<Record<string, string>>({});
  const [correctInterests, setCorrectInterests] = useState<Record<string, string>>({});
  const [correctAccounts, setCorrectAccounts] = useState<Record<string, string>>({});
  const [correctionReasons, setCorrectionReasons] = useState<Record<string, string>>({});
  const [receiptingPaymentId, setReceiptingPaymentId] = useState<string | null>(null);
  const [availableReceipts, setAvailableReceipts] = useState(receiptFiles);
  const [selectedReceipts, setSelectedReceipts] = useState<Record<string, string>>({});
  const [renewalDates, setRenewalDates] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function reload() {
    const response = await toastFetch("/api/obligations", { cache: "no-store" });
    if (!response.ok) throw new Error("REFRESH_FAILED");
    setOverview(await response.json());
  }
  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    const form = event.currentTarget; const data = new FormData(form);
    try { await postJson("/api/obligations", "POST", { kind: data.get("kind"), title: data.get("title"),
      currency: data.get("currency"), amount: data.get("amount"), counterparty: data.get("counterparty") || null,
      firstDueDate: data.get("firstDueDate"), frequency, calendar: data.get("calendar"),
      monthEndPolicy: data.get("monthEndPolicy"), untilDate: frequency === "monthly" ? data.get("untilDate") || null : null,
      operationId: newOperationId() }); await reload(); form.reset();
      setNotice(fa ? "تعهد و موعدهای آن ثبت شد." : "Obligation and due dates saved."); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "SAVE_FAILED"); }
    finally { setBusy(false); }
  }
  async function pay(occurrence: Occurrence) {
    setBusy(true); setError(""); setNotice("");
    try { await postJson(`/api/obligations/occurrences/${occurrence.id}/payments`, "POST",
      { amount: amounts[occurrence.id] || occurrence.remaining, fee: fees[occurrence.id] || "0",
        interest: interests[occurrence.id] || "0", accountId: selectedAccounts[occurrence.id],
        expectedVersion: occurrence.version, operationId: newOperationId() });
      await reload(); setNotice(fa ? "پرداخت و سند مالی ثبت شد." : "Payment and cash entry recorded."); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "PAYMENT_FAILED"); }
    finally { setBusy(false); }
  }
  function startCorrection(payment: Payment) {
    setEditingPaymentId(payment.id);
    setCorrectAmounts((current) => ({ ...current, [payment.id]: payment.amount }));
    setCorrectFees((current) => ({ ...current, [payment.id]: payment.fee }));
    setCorrectInterests((current) => ({ ...current, [payment.id]: payment.interest }));
    setCorrectAccounts((current) => ({ ...current, [payment.id]: payment.accountId ?? "" }));
    setCorrectionReasons((current) => ({ ...current, [payment.id]: "" }));
    setError("");
  }
  async function correctPayment(payment: Payment, action: "adjust" | "void") {
    setBusy(true); setError(""); setNotice("");
    try {
      await postJson(`/api/obligations/payments/${payment.id}`, "PATCH", {
        action, ...(action === "adjust" ? { amount: correctAmounts[payment.id],
          fee: correctFees[payment.id], interest: correctInterests[payment.id],
          accountId: correctAccounts[payment.id] } : {}),
        reason: correctionReasons[payment.id] ?? "", expectedVersion: payment.version,
        operationId: newOperationId(),
      });
      await reload(); setEditingPaymentId(null);
      setNotice(action === "adjust" ? fa ? "پرداخت و مانده اصلاح شدند." : "Payment and balance corrected."
        : fa ? "پرداخت برگشت داده شد." : "Payment voided.");
    } catch (failure) { setError(failure instanceof Error ? failure.message : "PAYMENT_CORRECTION_FAILED"); }
    finally { setBusy(false); }
  }
  async function attachPaymentReceipt(payment: Payment, fileId: string) {
    setBusy(true); setError(""); setNotice("");
    try {
      await postJson(`/api/obligations/payments/${payment.id}/receipt`, "POST", { fileId,
        expectedVersion: payment.version, operationId: newOperationId() });
      await reload(); setReceiptingPaymentId(null);
      setNotice(fa ? "رسید به پرداخت پیوست شد." : "Receipt attached to payment.");
    } catch (failure) { setError(failure instanceof Error ? failure.message : "PAYMENT_RECEIPT_FAILED");
      throw failure; }
    finally { setBusy(false); }
  }
  async function change(obligation: Obligation, action: "cancel" | "forgive") {
    if (!window.confirm(action === "cancel" ? fa ? "تعهد لغو شود؟" : "Cancel obligation?"
      : fa ? "باقی‌مانده بخشوده شود؟" : "Forgive remaining amount?")) return;
    setBusy(true); setError(""); setNotice("");
    try { await postJson(`/api/obligations/${obligation.id}`, "PATCH", { action,
      expectedVersion: obligation.version, operationId: newOperationId() });
      await reload(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "SAVE_FAILED"); }
    finally { setBusy(false); }
  }
  async function renew(obligation: Obligation) {
    setBusy(true); setError(""); setNotice("");
    try {
      await postJson(`/api/obligations/${obligation.id}`, "PATCH", { action: "renew",
        untilDate: renewalDates[obligation.id], expectedVersion: obligation.version,
        operationId: newOperationId() });
      await reload();
      setRenewalDates((current) => ({ ...current, [obligation.id]: "" }));
      setNotice(fa ? "برنامه تمدید شد و موعدهای جدید ساخته شدند."
        : "Schedule renewed and new due dates created.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "RENEWAL_FAILED"); }
    finally { setBusy(false); }
  }
  return <div className="page-stack">
    {error && <p className="form-error" role="alert">{fa ? `خطا: ${error}` : `Error: ${error}`}</p>}
    {notice && <p role="status">{notice}</p>}
    <section className="content-card glass-panel module-section">
      <h2>{fa ? "تعهد جدید" : "New obligation"}</h2>
      <form className="module-form" onSubmit={create}>
        <label className="field-label" htmlFor="obligation-kind">{fa ? "نوع" : "Type"}</label>
        <GlassSelect id="obligation-kind" name="kind" defaultValue="bill">
          <option value="bill">{fa ? "قبض" : "Bill"}</option><option value="subscription">{fa ? "اشتراک" : "Subscription"}</option>
          <option value="installment-purchase">{fa ? "خرید اقساطی" : "Installment purchase"}</option>
          <option value="loan-borrowed">{fa ? "بدهی" : "Debt"}</option><option value="loan-lent">{fa ? "طلب" : "Receivable"}</option>
        </GlassSelect>
        <label className="field-label" htmlFor="obligation-title">{fa ? "عنوان" : "Title"}</label>
        <input id="obligation-title" name="title" required maxLength={120} />
        <div className="module-grid-two"><div><label className="field-label" htmlFor="obligation-amount">{fa ? "مبلغ هر موعد" : "Amount per due date"}</label>
          <input id="obligation-amount" name="amount" type="text" inputMode="decimal" required /></div>
          <div><label className="field-label" htmlFor="obligation-currency">{fa ? "ارز" : "Currency"}</label>
            <GlassSelect id="obligation-currency" name="currency" defaultValue="IRT"><option value="IRT">IRT</option>
              <option value="IRR">IRR</option><option value="USD">USD</option><option value="EUR">EUR</option></GlassSelect></div></div>
        <label className="field-label" htmlFor="obligation-counterparty">{fa ? "طرف حساب" : "Counterparty"}</label>
        <input id="obligation-counterparty" name="counterparty" maxLength={120} />
        <label className="field-label" htmlFor="obligation-first">{fa ? "اولین موعد (تاریخ میلادی)" : "First due date (Gregorian)"}</label>
        <GlassDateInput id="obligation-first" name="firstDueDate" type="date" required />
        <label className="field-label" htmlFor="obligation-frequency">{fa ? "تکرار" : "Repeat"}</label>
        <GlassSelect id="obligation-frequency" value={frequency} onChange={(event) => setFrequency(event.target.value as typeof frequency)}>
          <option value="once">{fa ? "یک‌بار" : "Once"}</option><option value="monthly">{fa ? "ماهانه" : "Monthly"}</option></GlassSelect>
        {frequency === "monthly" && <><div className="module-grid-two"><div><label className="field-label" htmlFor="obligation-calendar">{fa ? "تقویم تکرار" : "Recurrence calendar"}</label>
          <GlassSelect id="obligation-calendar" name="calendar" defaultValue="persian"><option value="persian">{fa ? "شمسی" : "Persian"}</option>
            <option value="gregorian">{fa ? "میلادی" : "Gregorian"}</option></GlassSelect></div>
          <div><label className="field-label" htmlFor="obligation-policy">{fa ? "روز ناموجود ماه" : "Missing month day"}</label>
            <GlassSelect id="obligation-policy" name="monthEndPolicy" defaultValue="last-day">
              <option value="last-day">{fa ? "آخر ماه" : "Last day"}</option>
              <option value="skip">{fa ? "رد کردن ماه" : "Skip month"}</option></GlassSelect></div></div>
          <label className="field-label" htmlFor="obligation-until">{fa ? "پایان برنامه، اختیاری" : "Schedule end, optional"}</label>
          <GlassDateInput id="obligation-until" name="untilDate" type="date" /></>}
        {frequency === "once" && <><input type="hidden" name="calendar" value="gregorian" />
          <input type="hidden" name="monthEndPolicy" value="last-day" /></>}
        <button className="primary-button" type="submit" disabled={busy || !ready}>{fa ? "ثبت تعهد" : "Save obligation"}</button>
      </form>
    </section>
    {overview.obligations.length ? overview.obligations.map((obligation) => <section className="content-card glass-panel module-section" key={obligation.id}>
      <div className="section-heading"><h2>{obligation.title}</h2><small>{obligation.status}</small></div>
      <p>{obligation.kind} · {obligation.counterparty || (fa ? "بدون طرف حساب" : "No counterparty")} ·
        <bdi> {obligation.amount} {obligation.currency}</bdi></p>
      {obligation.frequency === "monthly" && <p>{obligation.untilDate
        ? fa ? `پایان فعلی برنامه: ${obligation.untilDate}` : `Current schedule end: ${obligation.untilDate}`
        : fa ? "برنامه بدون تاریخ پایان ادامه دارد." : "Schedule continues without an end date."}</p>}
      {obligation.kind === "loan-lent" && <p className="field-help">
        {fa ? "اصل طلب از مانده کم می‌شود؛ بهره درآمد است و کارمزد از وجه دریافتی کسر می‌شود."
          : "Principal reduces the receivable; interest is income and fees are withheld from the cash received."}
      </p>}
      {obligation.status === "active" && <div className="module-actions">
        <button className="secondary-button" type="button" disabled={busy || !ready} onClick={() => void change(obligation, "cancel")}>
          {fa ? "لغو" : "Cancel"}</button>
        <button className="secondary-button" type="button" disabled={busy || !ready} onClick={() => void change(obligation, "forgive")}>
          {fa ? "بخشودگی باقی‌مانده" : "Forgive remainder"}</button></div>}
      {obligation.status === "active" && obligation.frequency === "monthly" && obligation.untilDate &&
        <div className="module-actions">
          <label className="field-label" htmlFor={`obligation-renew-${obligation.id}`}>
            {fa ? "تمدید برنامه تا (میلادی)" : "Renew schedule through (Gregorian)"}</label>
          <GlassDateInput id={`obligation-renew-${obligation.id}`} type="date"
            min={dateMinusDays(obligation.untilDate, -1)} max={dateMinusDays(obligation.untilDate, -366)}
            value={renewalDates[obligation.id] ?? ""} disabled={busy || !ready}
            onChange={(event) => setRenewalDates((current) => ({ ...current,
              [obligation.id]: event.target.value }))} />
          <small>{fa ? "هر بار حداکثر یک سال تمدید می‌شود." : "Extend by up to one year at a time."}</small>
          <button className="secondary-button" type="button"
            disabled={busy || !ready || !renewalDates[obligation.id]}
            onClick={() => void renew(obligation)}>{fa ? "ثبت تمدید" : "Renew schedule"}</button>
        </div>}
      <div className="item-list">{overview.occurrences.filter((item) => item.obligationId === obligation.id).map((item) =>
        <div className="list-row" key={item.id}><span className="row-main"><strong>{item.dueDate}</strong>
          <small>{fa ? "پرداخت‌شده" : "Paid"}: {item.paidAmount} · {fa ? "باقی‌مانده" : "Remaining"}:
            <bdi> {item.remaining} {obligation.currency}</bdi> · {item.status}</small></span>
          {item.status === "due" && obligation.status === "active" && <div className="module-actions">
            <input aria-label={fa ? `مبلغ پرداخت ${item.dueDate}` : `Payment amount ${item.dueDate}`}
              placeholder={item.remaining} value={amounts[item.id] ?? ""} inputMode="decimal"
              disabled={!ready || busy}
              onChange={(event) => setAmounts((current) => ({ ...current, [item.id]: event.target.value }))} />
            <input aria-label={fa ? `بهرهٔ پرداخت ${item.dueDate}` : `Payment interest ${item.dueDate}`}
              placeholder={fa ? "بهره" : "Interest"} value={interests[item.id] ?? ""} inputMode="decimal"
              disabled={!ready || busy}
              onChange={(event) => setInterests((current) => ({ ...current, [item.id]: event.target.value }))} />
            <input aria-label={fa ? `کارمزد پرداخت ${item.dueDate}` : `Payment fee ${item.dueDate}`}
              placeholder={fa ? "کارمزد" : "Fee"} value={fees[item.id] ?? ""} inputMode="decimal"
              disabled={!ready || busy}
              onChange={(event) => setFees((current) => ({ ...current, [item.id]: event.target.value }))} />
            <GlassSelect aria-label={fa ? `حساب پرداخت ${item.dueDate}` : `Payment account ${item.dueDate}`}
              value={selectedAccounts[item.id] ?? ""}
              disabled={!ready || busy}
              onChange={(event) => setSelectedAccounts((current) => ({ ...current, [item.id]: event.target.value }))}>
              <option value="">{fa ? "حساب" : "Account"}</option>
              {accounts.filter((value) => value.currency === obligation.currency).map((value) =>
                <option key={value.id} value={value.id}>{value.name}</option>)}</GlassSelect>
            <button className="secondary-button" type="button" disabled={busy || !ready || !selectedAccounts[item.id]}
              onClick={() => void pay(item)}>{fa ? "ثبت پرداخت" : "Record payment"}</button></div>}
          {overview.payments.filter((payment) => payment.occurrenceId === item.id).map((payment) =>
            <div className="list-row" id={`payment-${payment.id}`} key={payment.id}>
              <span className="row-main"><strong>{obligation.kind === "loan-lent"
                ? fa ? "اصل دریافت" : "Principal received"
                : fa ? "اصل پرداخت" : "Principal paid"} · {payment.amount} {obligation.currency}</strong>
                <small>{new Date(payment.paidAt).toLocaleString(fa ? "fa-IR" : "en-US")}
                  {payment.voidedAt ? fa ? " · برگشت‌خورده" : " · voided" : ""}</small></span>
              {(payment.interest !== "0" || payment.fee !== "0") && <small>
                {fa ? "بهره" : "Interest"}: {payment.interest} · {fa ? "کارمزد" : "Fee"}: {payment.fee}
                <bdi> {obligation.currency}</bdi></small>}
              {!payment.voidedAt && obligation.status === "active" &&
                (editingPaymentId === payment.id ? <div className="module-form">
                  <input aria-label={fa ? "مبلغ اصلاح‌شده پرداخت" : "Corrected payment amount"}
                    inputMode="decimal" value={correctAmounts[payment.id] ?? ""}
                    onChange={(event) => setCorrectAmounts((current) => ({ ...current,
                      [payment.id]: event.target.value }))} />
                  <input aria-label={fa ? "بهرهٔ اصلاح‌شده پرداخت" : "Corrected payment interest"}
                    inputMode="decimal" value={correctInterests[payment.id] ?? ""}
                    onChange={(event) => setCorrectInterests((current) => ({ ...current,
                      [payment.id]: event.target.value }))} />
                  <input aria-label={fa ? "کارمزد اصلاح‌شده پرداخت" : "Corrected payment fee"}
                    inputMode="decimal" value={correctFees[payment.id] ?? ""}
                    onChange={(event) => setCorrectFees((current) => ({ ...current,
                      [payment.id]: event.target.value }))} />
                  <GlassSelect aria-label={fa ? "حساب اصلاح‌شده پرداخت" : "Corrected payment account"}
                    value={correctAccounts[payment.id] ?? ""}
                    onChange={(event) => setCorrectAccounts((current) => ({ ...current,
                      [payment.id]: event.target.value }))}>
                    <option value="">{fa ? "انتخاب حساب" : "Choose account"}</option>
                    {accounts.filter((account) => account.currency === obligation.currency).map((account) =>
                      <option key={account.id} value={account.id}>{account.name}</option>)}
                  </GlassSelect>
                  <input aria-label={fa ? "دلیل اصلاح پرداخت" : "Payment correction reason"}
                    placeholder={fa ? "دلیل اصلاح (حداقل ۳ حرف)" : "Reason (at least 3 characters)"}
                    maxLength={200} value={correctionReasons[payment.id] ?? ""}
                    onChange={(event) => setCorrectionReasons((current) => ({ ...current,
                      [payment.id]: event.target.value }))} />
                  <div className="module-actions">
                    <button className="primary-button" type="button"
                      disabled={busy || !correctAmounts[payment.id] || !correctAccounts[payment.id] ||
                        (correctionReasons[payment.id]?.trim().length ?? 0) < 3}
                      onClick={() => void correctPayment(payment, "adjust")}>
                      {fa ? "ذخیرهٔ اصلاح پرداخت" : "Save payment correction"}</button>
                    <button className="secondary-button" type="button"
                      disabled={busy || (correctionReasons[payment.id]?.trim().length ?? 0) < 3}
                      onClick={() => void correctPayment(payment, "void")}>
                      {fa ? "برگشت پرداخت" : "Void payment"}</button>
                    <button className="secondary-button" type="button" disabled={busy}
                      onClick={() => setEditingPaymentId(null)}>{fa ? "بستن" : "Close"}</button>
                  </div>
                </div> : <button className="secondary-button" type="button" disabled={busy || !ready}
                  onClick={() => startCorrection(payment)}>{fa ? "اصلاح پرداخت" : "Correct payment"}</button>)}
              {payment.receiptFileId ? <Link className="text-link"
                href={`/${locale}/files/${payment.receiptFileId}`}>{fa ? "دیدن رسید" : "View receipt"}</Link>
                : !payment.voidedAt && (receiptingPaymentId === payment.id ? <div className="module-form">
                  <FileUploader locale={locale} accept=".pdf,image/png,image/jpeg" toastSuccess={false}
                    onUploaded={async (file) => { setAvailableReceipts((current) => [file, ...current]);
                      await attachPaymentReceipt(payment, file.id); }} />
                  {availableReceipts.length > 0 && <div className="module-actions">
                    <GlassSelect aria-label={fa ? "رسید موجود پرداخت" : "Existing payment receipt"}
                      value={selectedReceipts[payment.id] ?? ""}
                      onChange={(event) => setSelectedReceipts((current) => ({ ...current,
                        [payment.id]: event.target.value }))}>
                      <option value="">{fa ? "انتخاب فایل موجود" : "Choose an existing file"}</option>
                      {availableReceipts.map((file) => <option value={file.id} key={file.id}>{file.filename}</option>)}
                    </GlassSelect>
                    <button className="secondary-button" type="button"
                      disabled={busy || !selectedReceipts[payment.id]}
                      onClick={() => void attachPaymentReceipt(payment, selectedReceipts[payment.id])
                        .catch(() => undefined)}>{fa ? "پیوست رسید" : "Attach receipt"}</button>
                  </div>}
                  <button className="secondary-button" type="button" disabled={busy}
                    onClick={() => setReceiptingPaymentId(null)}>{fa ? "بستن" : "Close"}</button>
                </div> : <button className="secondary-button" type="button" disabled={busy || !ready}
                  onClick={() => { setEditingPaymentId(null); setReceiptingPaymentId(payment.id); }}>
                  {fa ? "افزودن رسید" : "Add receipt"}</button>)}
            </div>)}
        </div>)}</div>
    </section>) : <p className="empty-message">{fa ? "هنوز تعهدی ثبت نشده است." : "No obligations yet."}</p>}
  </div>;
}
