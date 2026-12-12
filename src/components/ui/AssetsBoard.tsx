"use client";

import { toastFetch } from "@/src/components/ui/toast";



import { GlassDateTimeInput } from "@/src/components/ui/GlassDateTimeInput";
import { GlassSelect } from "@/src/components/ui/GlassSelect";
import { newOperationId } from "@/src/core/ids/operation-id";
import Link from "next/link";
import { useState } from "react";
import { FileUploader, type UploadedFile } from "./FileUploader";
import { useHydrated } from "./useHydrated";
import type { Locale } from "@/src/i18n/text";

type Position = { quantity: string; cost: string; averageCost: string; realized: string;
  unrealized: string | null; referencePrice: string | null; referenceSource: "manual" | null };
type Instrument = { id: string; symbol: string; name: string; unit: string; currency: string;
  precision: number; position: Position };
type Trade = { id: string; instrumentId: string; accountId: string; side: "buy" | "sell";
  quantity: string; executedPrice: string; referencePrice: string | null; fee: string;
  counterparty: string | null; occurredAt: string; settlementDueAt: string | null;
  settlementMode: "immediate" | "manual"; totalCash: string; settledAmount: string; remainingCash: string;
  settlements: { id: string; amount: string; occurredAt: string; transactionId: string }[];
  transactionId: string | null; receiptFileId: string | null; version: number };
type Overview = { instruments: Instrument[]; trades: Trade[] };
type Account = { id: string; name: string; currency: string };
function currentInstant() { return new Date().toISOString(); }
async function postJson(url: string, value: unknown, method = "POST") {
  const response = await toastFetch(url, { method, headers: { "Content-Type": "application/json" },
    body: JSON.stringify(value) });
  if (!response.ok) throw new Error((await response.json()).error || "SAVE_FAILED");
}
function localInputDate(instant: string | null) {
  if (!instant) return "";
  const date = new Date(instant);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
}
function inputInstant(value: FormDataEntryValue | null) {
  if (!value) return null;
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) throw new Error("INVALID_DATE");
  return date.toISOString();
}
export function AssetsBoard({ locale, initial, accounts, receiptFiles }: { locale: Locale; initial: Overview;
  accounts: Account[]; receiptFiles: UploadedFile[] }) {
  const fa = locale === "fa";
  const ready = useHydrated();
  const [overview, setOverview] = useState(initial);
  const [selected, setSelected] = useState("");
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [settlementMode, setSettlementMode] = useState<"immediate" | "manual">("immediate");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editingTradeId, setEditingTradeId] = useState<string | null>(null);
  const [receiptingTradeId, setReceiptingTradeId] = useState<string | null>(null);
  const [availableReceipts, setAvailableReceipts] = useState(receiptFiles);
  const [selectedReceipt, setSelectedReceipt] = useState<Record<string, string>>({});
  const instrument = overview.instruments.find((item) => item.id === selected);
  async function refresh() {
    const response = await toastFetch("/api/assets/instruments", { cache: "no-store" });
    if (!response.ok) throw new Error("REFRESH_FAILED");
    setOverview(await response.json());
  }
  async function addInstrument(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    const form = event.currentTarget; const data = new FormData(form);
    try { await postJson("/api/assets/instruments", { symbol: data.get("symbol"), name: data.get("name"),
      unit: data.get("unit"), currency: data.get("currency"), precision: Number(data.get("precision")),
      operationId: newOperationId() }); await refresh(); form.reset();
      setNotice(fa ? "دارایی افزوده شد." : "Asset added."); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "SAVE_FAILED"); }
    finally { setBusy(false); }
  }
  async function addTrade(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    const form = event.currentTarget; const data = new FormData(form);
    try { await postJson("/api/assets/trades", { instrumentId: selected, accountId: data.get("accountId"),
      side, quantity: data.get("quantity"), executedPrice: data.get("executedPrice"),
      referencePrice: data.get("referencePrice") || null, fee: data.get("fee") || "0",
      counterparty: data.get("counterparty") || null, occurredAt: currentInstant(),
      settlementMode, settlementDueAt: inputInstant(data.get("settlementDueAt")),
      operationId: newOperationId() }); await refresh(); form.reset(); setSettlementMode("immediate");
      setNotice(settlementMode === "manual" ? fa ? "معامله ثبت شد؛ وجه را با تسویه‌های جداگانه ثبت کنید."
        : "Trade recorded; record each cash settlement separately."
        : fa ? "معامله و سند مالی آن ثبت شد." : "Trade and cash entry recorded."); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "SAVE_FAILED"); }
    finally { setBusy(false); }
  }
  async function correctTrade(event: React.FormEvent<HTMLFormElement>, trade: Trade) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    const data = new FormData(event.currentTarget);
    try {
      await postJson(`/api/assets/trades/${trade.id}`, {
        accountId: data.get("accountId"), side: data.get("side"), quantity: data.get("quantity"),
        executedPrice: data.get("executedPrice"), referencePrice: data.get("referencePrice") || null,
        fee: data.get("fee") || "0", counterparty: data.get("counterparty") || null,
        occurredAt: inputInstant(data.get("occurredAt")),
        settlementDueAt: inputInstant(data.get("settlementDueAt")),
        reason: data.get("reason"), expectedVersion: trade.version, operationId: newOperationId(),
      }, "PATCH");
      await refresh(); setEditingTradeId(null);
      setNotice(fa ? "معامله، موجودی و تسویه‌های ثبت‌شده اصلاح شدند."
        : "Trade, holdings and recorded settlements corrected.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "TRADE_CORRECTION_FAILED"); }
    finally { setBusy(false); }
  }
  async function attachReceipt(trade: Trade, fileId: string) {
    setBusy(true); setError(""); setNotice("");
    try {
      await postJson(`/api/assets/trades/${trade.id}/receipt`, { fileId,
        expectedVersion: trade.version, operationId: newOperationId() });
      await refresh(); setReceiptingTradeId(null);
      setNotice(fa ? "رسید به معامله پیوست شد." : "Receipt attached to trade.");
    } catch (failure) { setError(failure instanceof Error ? failure.message : "TRADE_RECEIPT_FAILED");
      throw failure; }
    finally { setBusy(false); }
  }
  async function settleTrade(event: React.FormEvent<HTMLFormElement>, trade: Trade) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      await postJson(`/api/assets/trades/${trade.id}/settlements`, { amount: data.get("amount"),
        expectedVersion: trade.version, operationId: newOperationId() });
      await refresh(); form.reset();
      setNotice(fa ? "تسویه و سند نقدی آن ثبت شد." : "Settlement and cash entry recorded.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "TRADE_SETTLEMENT_FAILED"); }
    finally { setBusy(false); }
  }
  return <div className="page-stack">
    {error && <p className="form-error" role="alert">{fa ? `خطا: ${error}` : `Error: ${error}`}</p>}
    {notice && <p role="status">{notice}</p>}
    <section className="content-card glass-panel module-section">
      <h2>{fa ? "دارایی جدید" : "New asset"}</h2>
      <p>{fa ? "نماد و واحد را خودتان تعریف کنید؛ قیمت مرجع، دادهٔ زندهٔ بازار نیست."
        : "Define your own symbol and unit. A manual reference price is not a live market quote."}</p>
      <form className="module-form" onSubmit={addInstrument}>
        <div className="module-grid-two"><div><label className="field-label" htmlFor="asset-symbol">{fa ? "نماد" : "Symbol"}</label>
          <input id="asset-symbol" name="symbol" required maxLength={30} dir="ltr" /></div>
          <div><label className="field-label" htmlFor="asset-name">{fa ? "نام" : "Name"}</label>
            <input id="asset-name" name="name" required maxLength={100} /></div></div>
        <div className="module-grid-two"><div><label className="field-label" htmlFor="asset-unit">{fa ? "واحد دارایی" : "Asset unit"}</label>
          <input id="asset-unit" name="unit" required maxLength={30} placeholder={fa ? "گرم، عدد، سهم..." : "gram, share, item..."} /></div>
          <div><label className="field-label" htmlFor="asset-currency">{fa ? "ارز قیمت" : "Price currency"}</label>
            <GlassSelect id="asset-currency" name="currency" defaultValue="IRT"><option value="IRT">IRT</option>
              <option value="IRR">IRR</option><option value="USD">USD</option><option value="EUR">EUR</option></GlassSelect></div></div>
        <label className="field-label" htmlFor="asset-precision">{fa ? "رقم اعشار مقدار" : "Quantity decimal places"}</label>
        <input id="asset-precision" name="precision" type="number" inputMode="numeric" min="0" max="12" defaultValue="4" required />
        <button className="primary-button" type="submit" disabled={busy || !ready}>{fa ? "افزودن دارایی" : "Add asset"}</button>
      </form>
    </section>
    <section className="content-card glass-panel module-section">
      <h2>{fa ? "موجودی و سود" : "Holdings and profit"}</h2>
      {overview.instruments.length ? <div className="item-list">{overview.instruments.map((item) =>
        <div className="list-row" key={item.id}><span className="row-main"><strong>{item.name} · {item.symbol}</strong>
          <small>{fa ? "میانگین خرید" : "Average cost"}: <bdi>{item.position.averageCost} {item.currency}/{item.unit}</bdi></small>
          <small>{fa ? "سود تحقق‌یافته" : "Realized profit"}: <bdi>{item.position.realized} {item.currency}</bdi></small>
          {item.position.unrealized !== null && <small>{fa ? "سود محقق‌نشده با قیمت مرجع دستی" : "Unrealized at manual reference price"}:
            <bdi> {item.position.unrealized} {item.currency}</bdi></small>}</span>
          <bdi>{item.position.quantity} {item.unit}</bdi></div>)}</div>
        : <p className="empty-message">{fa ? "دارایی ثبت نشده است." : "No assets yet."}</p>}
    </section>
    <section className="content-card glass-panel module-section">
      <h2>{fa ? "ثبت معامله" : "Record trade"}</h2>
      {!accounts.length && <p>{fa ? "برای معامله، ابتدا یک حساب مالی با ارز یکسان بسازید." : "Create a matching currency account first."}
        <Link className="text-link" href={`/${locale}/finance`}>{fa ? "حساب‌ها" : "Accounts"}</Link></p>}
      <form className="module-form" onSubmit={addTrade}>
        <label className="field-label" htmlFor="trade-instrument">{fa ? "دارایی" : "Asset"}</label>
        <GlassSelect id="trade-instrument" value={selected} onChange={(event) => setSelected(event.target.value)}
          disabled={!ready || busy} required>
          <option value="">{fa ? "انتخاب" : "Choose"}</option>
          {overview.instruments.map((item) => <option value={item.id} key={item.id}>{item.name} ({item.currency})</option>)}</GlassSelect>
        <label className="field-label" htmlFor="trade-account">{fa ? "حساب تسویه" : "Cash account"}</label>
        <GlassSelect id="trade-account" name="accountId" disabled={!ready || busy} required>
          <option value="">{fa ? "انتخاب" : "Choose"}</option>
          {accounts.filter((value) => value.currency === instrument?.currency).map((value) =>
            <option value={value.id} key={value.id}>{value.name}</option>)}</GlassSelect>
        <label className="field-label" htmlFor="trade-side">{fa ? "جهت" : "Side"}</label>
        <GlassSelect id="trade-side" value={side} onChange={(event) => setSide(event.target.value as typeof side)}>
          <option value="buy">{fa ? "خرید" : "Buy"}</option><option value="sell">{fa ? "فروش" : "Sell"}</option></GlassSelect>
        <div className="module-grid-two"><div><label className="field-label" htmlFor="trade-quantity">{fa ? "مقدار" : "Quantity"}</label>
          <input id="trade-quantity" name="quantity" type="text" inputMode="decimal" required /></div>
          <div><label className="field-label" htmlFor="trade-price">{fa ? "قیمت هر واحد" : "Price per unit"}</label>
            <input id="trade-price" name="executedPrice" type="text" inputMode="decimal" required /></div></div>
        <div className="module-grid-two"><div><label className="field-label" htmlFor="trade-fee">{fa ? "کارمزد" : "Fee"}</label>
          <input id="trade-fee" name="fee" type="text" inputMode="decimal" defaultValue="0" required /></div>
          <div><label className="field-label" htmlFor="trade-reference">{fa ? "قیمت مرجع دستی، اختیاری" : "Manual reference price, optional"}</label>
            <input id="trade-reference" name="referencePrice" type="text" inputMode="decimal" /></div></div>
        <label className="field-label" htmlFor="trade-counterparty">{fa ? "طرف معامله" : "Counterparty"}</label>
        <input id="trade-counterparty" name="counterparty" maxLength={120} />
        <label className="field-label" htmlFor="trade-settlement-mode">{fa ? "تسویهٔ وجه" : "Cash settlement"}</label>
        <GlassSelect id="trade-settlement-mode" value={settlementMode}
          onChange={(event) => setSettlementMode(event.target.value as typeof settlementMode)}>
          <option value="immediate">{fa ? "کامل هنگام ثبت" : "Full on recording"}</option>
          <option value="manual">{fa ? "جزئی یا بعداً" : "Partial or later"}</option>
        </GlassSelect>
        {settlementMode === "manual" && <><label className="field-label" htmlFor="trade-settlement-due">
          {fa ? "موعد یادآوری تسویه (اختیاری)" : "Settlement reminder time (optional)"}</label>
          <GlassDateTimeInput id="trade-settlement-due" name="settlementDueAt" type="datetime-local" step={1} /></>}
        <button className="primary-button" type="submit" disabled={!ready || busy || !instrument ||
          !accounts.some((item) => item.currency === instrument.currency)}>
          {fa ? "ثبت معامله" : "Record trade"}</button>
      </form>
      <h3>{fa ? "معاملات اخیر" : "Recent trades"}</h3>
      {overview.trades.length ? <div className="item-list">{overview.trades.map((item) =>
        <div className="list-row" key={item.id} id={`trade-${item.id}`}>
        <span className="row-main"><strong>{item.side === "buy" ? fa ? "خرید" : "Buy" : fa ? "فروش" : "Sell"} ·
          {overview.instruments.find((asset) => asset.id === item.instrumentId)?.symbol}</strong>
          <small>{new Date(item.occurredAt).toLocaleString(fa ? "fa-IR" : "en-US")}</small></span>
        <bdi>{item.quantity} × {item.executedPrice}</bdi>
        <small>{fa ? "وجه معامله" : "Trade cash"}: <bdi>{item.totalCash}</bdi> ·
          {fa ? "تسویه‌شده" : "Settled"}: <bdi>{item.settledAmount}</bdi> ·
          {fa ? "باقی‌مانده" : "Remaining"}: <bdi>{item.remainingCash}</bdi>
          {" "}{overview.instruments.find((asset) => asset.id === item.instrumentId)?.currency}</small>
        {item.settlements.length > 0 && <small>{fa ? "تسویه‌ها" : "Settlements"}: {item.settlements.map((entry) =>
          entry.amount).join(" + ")}</small>}
        {item.settlementMode === "manual" && item.remainingCash !== "0" && <form className="module-form"
          onSubmit={(event) => void settleTrade(event, item)}>
          <label className="field-label" htmlFor={`trade-settle-${item.id}`}>
            {fa ? "مبلغ تسویهٔ جدید" : "New settlement amount"}</label>
          <input id={`trade-settle-${item.id}`} name="amount" inputMode="decimal"
            placeholder={item.remainingCash} required />
          <button className="secondary-button" type="submit" disabled={busy || !ready}>
            {fa ? "ثبت تسویه" : "Record settlement"}</button>
        </form>}
        {editingTradeId === item.id ? <form className="module-form" key={`${item.id}:${item.version}`}
          onSubmit={(event) => void correctTrade(event, item)}>
          <label className="field-label" htmlFor={`trade-correct-account-${item.id}`}>
            {fa ? "حساب تسویه" : "Cash account"}</label>
          <GlassSelect id={`trade-correct-account-${item.id}`} name="accountId" defaultValue={item.accountId} required>
            {accounts.filter((account) => account.currency === overview.instruments.find((asset) =>
              asset.id === item.instrumentId)?.currency).map((account) =>
              <option key={account.id} value={account.id}>{account.name}</option>)}
          </GlassSelect>
          <div className="module-grid-two"><div><label className="field-label" htmlFor={`trade-correct-side-${item.id}`}>
            {fa ? "جهت" : "Side"}</label><GlassSelect id={`trade-correct-side-${item.id}`} name="side" defaultValue={item.side}>
            <option value="buy">{fa ? "خرید" : "Buy"}</option><option value="sell">{fa ? "فروش" : "Sell"}</option>
          </GlassSelect></div><div><label className="field-label" htmlFor={`trade-correct-quantity-${item.id}`}>
            {fa ? "مقدار" : "Quantity"}</label><input id={`trade-correct-quantity-${item.id}`} name="quantity"
              inputMode="decimal" defaultValue={item.quantity} required /></div></div>
          <div className="module-grid-two"><div><label className="field-label" htmlFor={`trade-correct-price-${item.id}`}>
            {fa ? "قیمت هر واحد" : "Unit price"}</label><input id={`trade-correct-price-${item.id}`}
              name="executedPrice" inputMode="decimal" defaultValue={item.executedPrice} required /></div>
            <div><label className="field-label" htmlFor={`trade-correct-fee-${item.id}`}>
              {fa ? "کارمزد" : "Fee"}</label><input id={`trade-correct-fee-${item.id}`} name="fee"
                inputMode="decimal" defaultValue={item.fee} required /></div></div>
          <label className="field-label" htmlFor={`trade-correct-reference-${item.id}`}>
            {fa ? "قیمت مرجع دستی" : "Manual reference price"}</label>
          <input id={`trade-correct-reference-${item.id}`} name="referencePrice" inputMode="decimal"
            defaultValue={item.referencePrice ?? ""} />
          <label className="field-label" htmlFor={`trade-correct-counterparty-${item.id}`}>
            {fa ? "طرف معامله" : "Counterparty"}</label>
          <input id={`trade-correct-counterparty-${item.id}`} name="counterparty"
            defaultValue={item.counterparty ?? ""} maxLength={120} />
          <label className="field-label" htmlFor={`trade-correct-time-${item.id}`}>
            {fa ? "زمان محلی معامله" : "Local trade time"}</label>
          <GlassDateTimeInput id={`trade-correct-time-${item.id}`} name="occurredAt" type="datetime-local" step={1}
            defaultValue={localInputDate(item.occurredAt)} required />
          <label className="field-label" htmlFor={`trade-correct-due-${item.id}`}>
            {fa ? "زمان یادآوری تسویه (اختیاری)" : "Settlement reminder time (optional)"}</label>
          <GlassDateTimeInput id={`trade-correct-due-${item.id}`} name="settlementDueAt" type="datetime-local" step={1}
            defaultValue={localInputDate(item.settlementDueAt)} />
          <label className="field-label" htmlFor={`trade-correct-reason-${item.id}`}>
            {fa ? "دلیل اصلاح" : "Correction reason"}</label>
          <input id={`trade-correct-reason-${item.id}`} name="reason" minLength={3} maxLength={200} required />
          <div className="module-actions"><button className="primary-button" type="submit" disabled={busy || !ready}>
            {fa ? "ذخیرهٔ اصلاح معامله" : "Save trade correction"}</button>
            <button className="secondary-button" type="button" disabled={busy || !ready}
              onClick={() => setEditingTradeId(null)}>{fa ? "بستن" : "Close"}</button></div>
        </form> : <button className="secondary-button" type="button" disabled={busy || !ready}
          onClick={() => { setReceiptingTradeId(null); setEditingTradeId(item.id); }}>
            {fa ? "اصلاح معامله" : "Correct trade"}</button>}
        {item.receiptFileId ? <Link className="text-link" href={`/${locale}/files/${item.receiptFileId}`}>
          {fa ? "دیدن رسید" : "View receipt"}</Link>
          : receiptingTradeId === item.id ? <div className="module-form">
            <FileUploader locale={locale} accept=".pdf,image/png,image/jpeg" toastSuccess={false}
              onUploaded={async (file) => { setAvailableReceipts((current) => [file, ...current]);
                await attachReceipt(item, file.id); }} />
            {availableReceipts.length > 0 && <div className="module-actions">
              <GlassSelect aria-label={fa ? "رسید موجود معامله" : "Existing trade receipt"}
                value={selectedReceipt[item.id] ?? ""}
                onChange={(event) => setSelectedReceipt((current) => ({ ...current,
                  [item.id]: event.target.value }))}>
                <option value="">{fa ? "انتخاب فایل موجود" : "Choose an existing file"}</option>
                {availableReceipts.map((file) => <option value={file.id} key={file.id}>{file.filename}</option>)}
              </GlassSelect>
              <button className="secondary-button" type="button" disabled={busy || !ready || !selectedReceipt[item.id]}
                onClick={() => void attachReceipt(item, selectedReceipt[item.id]).catch(() => undefined)}>
                {fa ? "پیوست رسید" : "Attach receipt"}</button>
            </div>}
            <button className="secondary-button" type="button" disabled={busy || !ready}
              onClick={() => setReceiptingTradeId(null)}>{fa ? "بستن" : "Close"}</button>
          </div> : <button className="secondary-button" type="button" disabled={busy || !ready}
            onClick={() => { setEditingTradeId(null); setReceiptingTradeId(item.id); }}>
            {fa ? "افزودن رسید" : "Add receipt"}</button>}
      </div>)}</div>
        : <p className="empty-message">{fa ? "هنوز معامله‌ای ندارید." : "No trades yet."}</p>}
    </section>
  </div>;
}
