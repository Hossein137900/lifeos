"use client";

import { toastFetch } from "@/src/components/ui/toast";


import { GlassSelect } from "@/src/components/ui/GlassSelect";
import { newOperationId } from "@/src/core/ids/operation-id";
import Link from "next/link";
import { useState } from "react";
import { FileUploader, type UploadedFile } from "./FileUploader";
import type { Locale } from "@/src/i18n/text";

type List = {
  id: string;
  title: string;
  currency: string;
  kind: "shopping" | "wishlist";
  status: string;
  version: number;
};
type Item = {
  id: string;
  listId: string;
  title: string;
  quantity: string;
  unit: string;
  estimate: string | null;
  actual: string | null;
  priority: string;
  status: "needed" | "bought";
  originListId: string | null;
  transactionId: string | null;
  purchaseAccountId: string | null;
  receiptFileId: string | null;
  version: number;
};
type Account = { id: string; name: string; currency: string };
type Overview = { lists: List[]; items: Item[] };
async function post(url: string, method: string, data: unknown) {
  const response = await toastFetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!response.ok)
    throw new Error((await response.json()).error || "SAVE_FAILED");
  return response.json();
}
export function ShoppingBoard({
  locale,
  initial,
  accounts,
  receiptFiles,
}: {
  locale: Locale;
  initial: Overview;
  accounts: Account[];
  receiptFiles: UploadedFile[];
}) {
  const fa = locale === "fa";
  const [overview, setOverview] = useState(initial);
  const [actual, setActual] = useState<Record<string, string>>({});
  const [account, setAccount] = useState<Record<string, string>>({});
  const [moveTarget, setMoveTarget] = useState<Record<string, string>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [receiptingId, setReceiptingId] = useState<string | null>(null);
  const [availableReceipts, setAvailableReceipts] = useState(receiptFiles);
  const [selectedReceipt, setSelectedReceipt] = useState<Record<string, string>>({});
  const [reason, setReason] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function reload() {
    const response = await toastFetch("/api/shopping", { cache: "no-store" });
    if (!response.ok) throw new Error("REFRESH_FAILED");
    setOverview(await response.json());
  }
  async function addList(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      await post("/api/shopping", "POST", {
        title: data.get("title"),
        currency: data.get("currency"),
        kind: data.get("kind"),
        operationId: newOperationId(),
      });
      await reload();
      form.reset();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "SAVE_FAILED");
    } finally {
      setBusy(false);
    }
  }
  async function addItem(event: React.FormEvent<HTMLFormElement>, list: List) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      await post(`/api/shopping/${list.id}/items`, "POST", {
        title: data.get("title"),
        quantity: data.get("quantity"),
        unit: data.get("unit"),
        estimate: data.get("estimate") || null,
        priority: data.get("priority"),
        operationId: newOperationId(),
      });
      await reload();
      form.reset();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "SAVE_FAILED");
    } finally {
      setBusy(false);
    }
  }
  async function changeItem(item: Item, action: "buy" | "undo") {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await post(`/api/shopping/items/${item.id}`, "PATCH", {
        action,
        ...(action === "buy"
          ? {
              actual: actual[item.id] || item.estimate || "",
              accountId: account[item.id] || null,
            }
          : {}),
        expectedVersion: item.version,
        operationId: newOperationId(),
      });
      await reload();
      setNotice(
        action === "buy"
          ? fa
            ? "خرید ثبت شد."
            : "Purchase recorded."
          : fa
            ? "علامت خرید برداشته شد."
            : "Purchase unchecked.",
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "SAVE_FAILED");
    } finally {
      setBusy(false);
    }
  }
  async function move(item: Item, list: List) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const targetListId =
        moveTarget[item.id] ||
        overview.lists.find(
          (value) =>
            value.kind === "shopping" && value.currency === list.currency,
        )?.id;
      if (!targetListId) throw new Error("CREATE_SHOPPING_LIST_FIRST");
      await post(`/api/shopping/items/${item.id}/move`, "POST", {
        targetListId,
        expectedVersion: item.version,
        operationId: newOperationId(),
      });
      await reload();
      setNotice(
        fa
          ? "خواسته به فهرست خرید منتقل شد."
          : "Wish moved to the shopping list.",
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "MOVE_FAILED");
    } finally {
      setBusy(false);
    }
  }
  function startCorrection(item: Item) {
    setEditingId(item.id);
    setReceiptingId(null);
    setActual((current) => ({ ...current, [item.id]: item.actual ?? "" }));
    setAccount((current) => ({ ...current, [item.id]: item.purchaseAccountId ?? "" }));
    setReason((current) => ({ ...current, [item.id]: "" }));
    setError("");
  }
  async function correctPurchase(item: Item, action: "adjust" | "undoPurchase") {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await post(`/api/shopping/items/${item.id}`, "PATCH", {
        action,
        ...(action === "adjust" ? { actual: actual[item.id] ?? "", accountId: account[item.id] || null } : {}),
        reason: reason[item.id] ?? "",
        expectedVersion: item.version,
        operationId: newOperationId(),
      });
      await reload();
      setEditingId(null);
      setNotice(action === "adjust"
        ? fa ? "خرید و هزینهٔ مرتبط اصلاح شدند." : "Purchase and linked expense corrected."
        : fa ? "خرید و هزینهٔ مرتبط برگشت داده شدند." : "Purchase and linked expense reversed.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "CORRECTION_FAILED");
    } finally {
      setBusy(false);
    }
  }
  async function attachReceipt(item: Item, fileId: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await post(`/api/shopping/items/${item.id}/receipt`, "POST", { fileId,
        expectedVersion: item.version, operationId: newOperationId() });
      await reload();
      setReceiptingId(null);
      setNotice(fa ? "رسید به خرید پیوست شد." : "Receipt attached to purchase.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "RECEIPT_ATTACH_FAILED");
      throw failure;
    } finally {
      setBusy(false);
    }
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
        <h2>{fa ? "فهرست جدید" : "New list"}</h2>
        <form className="module-form" onSubmit={addList}>
          <label className="field-label" htmlFor="shopping-list-title">
            {fa ? "نام فهرست" : "List name"}
          </label>
          <input
            id="shopping-list-title"
            name="title"
            minLength={2}
            maxLength={100}
            required
          />
          <label className="field-label" htmlFor="shopping-list-currency">
            {fa ? "ارز قیمت‌ها" : "Price currency"}
          </label>
          <GlassSelect
            id="shopping-list-currency"
            name="currency"
            defaultValue="IRT"
          >
            <option value="IRT">IRT</option>
            <option value="IRR">IRR</option>
            <option value="USD">USD</option>
            <option value="EUR">EUR</option>
          </GlassSelect>
          <label className="field-label" htmlFor="shopping-list-kind">
            {fa ? "نوع فهرست" : "List type"}
          </label>
          <GlassSelect id="shopping-list-kind" name="kind" defaultValue="shopping">
            <option value="shopping">
              {fa ? "فهرست خرید" : "Shopping list"}
            </option>
            <option value="wishlist">{fa ? "خواسته‌ها" : "Wishlist"}</option>
          </GlassSelect>
          <button className="primary-button" type="submit" disabled={busy}>
            {fa ? "ساخت فهرست" : "Create list"}
          </button>
        </form>
      </section>
      {overview.lists.length ? (
        overview.lists.map((list) => (
          <section
            className="content-card glass-panel module-section"
            key={list.id}
          >
            <h2>
              {list.title} · {list.currency} ·{" "}
              {list.kind === "wishlist"
                ? fa
                  ? "خواسته‌ها"
                  : "Wishlist"
                : fa
                  ? "خرید"
                  : "Shopping"}
            </h2>
            <form
              className="module-form"
              onSubmit={(event) => void addItem(event, list)}
            >
              <label
                className="field-label"
                htmlFor={`shopping-title-${list.id}`}
              >
                {fa ? "کالا یا خواسته" : "Item or wish"}
              </label>
              <input
                id={`shopping-title-${list.id}`}
                name="title"
                required
                maxLength={160}
              />
              <div className="module-grid-two">
                <div>
                  <label
                    className="field-label"
                    htmlFor={`shopping-quantity-${list.id}`}
                  >
                    {fa ? "تعداد" : "Quantity"}
                  </label>
                  <input
                    id={`shopping-quantity-${list.id}`}
                    name="quantity"
                    type="text"
                    inputMode="decimal"
                    defaultValue="1"
                    required
                  />
                </div>
                <div>
                  <label
                    className="field-label"
                    htmlFor={`shopping-unit-${list.id}`}
                  >
                    {fa ? "واحد" : "Unit"}
                  </label>
                  <input
                    id={`shopping-unit-${list.id}`}
                    name="unit"
                    defaultValue={fa ? "عدد" : "item"}
                    required
                  />
                </div>
              </div>
              <div className="module-grid-two">
                <div>
                  <label
                    className="field-label"
                    htmlFor={`shopping-estimate-${list.id}`}
                  >
                    {fa ? "قیمت تخمینی" : "Estimated price"}
                  </label>
                  <input
                    id={`shopping-estimate-${list.id}`}
                    name="estimate"
                    type="text"
                    inputMode="decimal"
                  />
                </div>
                <div>
                  <label
                    className="field-label"
                    htmlFor={`shopping-priority-${list.id}`}
                  >
                    {fa ? "اولویت" : "Priority"}
                  </label>
                  <GlassSelect id={`shopping-priority-${list.id}`} name="priority">
                    <option value="normal">{fa ? "عادی" : "Normal"}</option>
                    <option value="high">{fa ? "بالا" : "High"}</option>
                  </GlassSelect>
                </div>
              </div>
              <button className="primary-button" type="submit" disabled={busy}>
                {fa ? "افزودن" : "Add item"}
              </button>
            </form>
            <div className="item-list">
              {overview.items
                .filter((item) => item.listId === list.id)
                .map((item) => (
                  <div className="list-row" key={item.id} id={`shopping-item-${item.id}`}>
                    <span className="row-main">
                      <strong>{item.title}</strong>
                      <small>
                        {item.quantity} {item.unit} ·
                        {item.status === "bought"
                          ? fa
                            ? "خریده‌شده"
                            : "Bought"
                          : fa
                            ? "نیاز"
                            : "Needed"}
                        {item.estimate
                          ? ` · ${item.estimate} ${list.currency}`
                          : ""}
                        {item.transactionId
                          ? fa
                            ? " · هزینه ثبت شده"
                            : " · expense recorded"
                          : ""}
                        {item.receiptFileId ? fa ? " · رسید پیوست شده" : " · receipt attached" : ""}
                      </small>
                    </span>
                    {item.status === "needed" && list.kind === "wishlist" ? (
                      <div className="module-actions">
                        <GlassSelect
                          aria-label={
                            fa
                              ? `فهرست مقصد ${item.title}`
                              : `Target list for ${item.title}`
                          }
                          value={
                            moveTarget[item.id] ??
                            overview.lists.find(
                              (value) =>
                                value.kind === "shopping" &&
                                value.currency === list.currency,
                            )?.id ??
                            ""
                          }
                          onChange={(event) =>
                            setMoveTarget((current) => ({
                              ...current,
                              [item.id]: event.target.value,
                            }))
                          }
                        >
                          {overview.lists
                            .filter(
                              (value) =>
                                value.kind === "shopping" &&
                                value.currency === list.currency,
                            )
                            .map((value) => (
                              <option key={value.id} value={value.id}>
                                {value.title}
                              </option>
                            ))}
                        </GlassSelect>
                        <button
                          className="secondary-button"
                          type="button"
                          disabled={
                            busy ||
                            !overview.lists.some(
                              (value) =>
                                value.kind === "shopping" &&
                                value.currency === list.currency,
                            )
                          }
                          onClick={() => void move(item, list)}
                        >
                          {fa ? "انتقال به خرید" : "Move to shopping"}
                        </button>
                      </div>
                    ) : item.status === "needed" ? (
                      <div className="module-actions">
                        <input
                          aria-label={
                            fa
                              ? `مبلغ واقعی ${item.title}`
                              : `Actual price for ${item.title}`
                          }
                          placeholder={fa ? "مبلغ واقعی" : "Actual price"}
                          inputMode="decimal"
                          value={actual[item.id] ?? ""}
                          onChange={(event) =>
                            setActual((current) => ({
                              ...current,
                              [item.id]: event.target.value,
                            }))
                          }
                        />
                        <GlassSelect
                          aria-label={
                            fa
                              ? `حساب پرداخت ${item.title}`
                              : `Payment account for ${item.title}`
                          }
                          value={account[item.id] ?? ""}
                          onChange={(event) =>
                            setAccount((current) => ({
                              ...current,
                              [item.id]: event.target.value,
                            }))
                          }
                        >
                          <option value="">
                            {fa ? "بدون ثبت هزینه" : "No expense"}
                          </option>
                          {accounts
                            .filter((value) => value.currency === list.currency)
                            .map((value) => (
                              <option key={value.id} value={value.id}>
                                {value.name}
                              </option>
                            ))}
                        </GlassSelect>
                        <button
                          className="secondary-button"
                          type="button"
                          disabled={busy}
                          onClick={() => void changeItem(item, "buy")}
                        >
                          {fa ? "ثبت خرید" : "Record purchase"}
                        </button>
                      </div>
                    ) : editingId === item.id ? (
                      <div className="module-form">
                        <div className="module-actions">
                          <input
                            aria-label={fa ? `مبلغ اصلاح‌شده ${item.title}` : `Corrected amount for ${item.title}`}
                            inputMode="decimal"
                            value={actual[item.id] ?? ""}
                            onChange={(event) => setActual((current) => ({ ...current, [item.id]: event.target.value }))}
                          />
                          <GlassSelect
                            aria-label={fa ? `حساب اصلاح‌شده ${item.title}` : `Corrected account for ${item.title}`}
                            value={account[item.id] ?? ""}
                            onChange={(event) => setAccount((current) => ({ ...current, [item.id]: event.target.value }))}
                          >
                            <option value="">{fa ? "بدون ثبت هزینه" : "No expense"}</option>
                            {accounts.filter((value) => value.currency === list.currency).map((value) =>
                              <option key={value.id} value={value.id}>{value.name}</option>)}
                          </GlassSelect>
                        </div>
                        <input
                          aria-label={fa ? `دلیل اصلاح ${item.title}` : `Correction reason for ${item.title}`}
                          placeholder={fa ? "دلیل اصلاح (حداقل ۳ حرف)" : "Reason (at least 3 characters)"}
                          maxLength={200}
                          value={reason[item.id] ?? ""}
                          onChange={(event) => setReason((current) => ({ ...current, [item.id]: event.target.value }))}
                        />
                        <small>{fa ? "انتخاب «بدون ثبت هزینه» هزینهٔ قبلی را برمی‌گرداند." :
                          "Choosing No expense reverses the previous expense."}</small>
                        <div className="module-actions">
                          <button className="primary-button" type="button"
                            disabled={busy || (reason[item.id]?.trim().length ?? 0) < 3 || !actual[item.id]}
                            onClick={() => void correctPurchase(item, "adjust")}> {fa ? "ذخیرهٔ اصلاح" : "Save correction"}</button>
                          <button className="secondary-button" type="button"
                            disabled={busy || (reason[item.id]?.trim().length ?? 0) < 3}
                            onClick={() => void correctPurchase(item, "undoPurchase")}>{fa ? "لغو خرید" : "Undo purchase"}</button>
                          <button className="secondary-button" type="button" disabled={busy}
                            onClick={() => setEditingId(null)}>{fa ? "بستن" : "Close"}</button>
                        </div>
                      </div>
                    ) : (
                      <button
                        className="secondary-button"
                        type="button"
                        disabled={busy}
                        onClick={() => startCorrection(item)}
                      >
                        {fa ? "اصلاح خرید" : "Correct purchase"}
                      </button>
                    )}
                    {item.receiptFileId && item.status === "bought" &&
                      <Link className="text-link" href={`/${locale}/files/${item.receiptFileId}`}>
                        {fa ? "دیدن رسید" : "View receipt"}</Link>}
                    {item.status === "bought" && !item.receiptFileId && receiptingId !== item.id &&
                      <button className="secondary-button" type="button" disabled={busy}
                        onClick={() => { setEditingId(null); setReceiptingId(item.id); }}>
                        {fa ? "افزودن رسید" : "Add receipt"}</button>}
                    {item.status === "bought" && !item.receiptFileId && receiptingId === item.id &&
                      <div className="module-form">
                        <FileUploader locale={locale} accept=".pdf,image/png,image/jpeg" toastSuccess={false}
                          onUploaded={async (file) => {
                            setAvailableReceipts((current) => [file, ...current]);
                            await attachReceipt(item, file.id);
                          }} />
                        {availableReceipts.length > 0 && <div className="module-actions">
                          <GlassSelect aria-label={fa ? `رسید موجود برای ${item.title}` : `Existing receipt for ${item.title}`}
                            value={selectedReceipt[item.id] ?? ""}
                            onChange={(event) => setSelectedReceipt((current) => ({ ...current,
                              [item.id]: event.target.value }))}>
                            <option value="">{fa ? "انتخاب فایل موجود" : "Choose an existing file"}</option>
                            {availableReceipts.map((file) => <option value={file.id} key={file.id}>{file.filename}</option>)}
                          </GlassSelect>
                          <button className="secondary-button" type="button"
                            disabled={busy || !selectedReceipt[item.id]}
                            onClick={() => void attachReceipt(item, selectedReceipt[item.id]).catch(() => undefined)}>
                            {fa ? "پیوست رسید" : "Attach receipt"}</button>
                        </div>}
                        <button className="secondary-button" type="button" disabled={busy}
                          onClick={() => setReceiptingId(null)}>{fa ? "بستن" : "Close"}</button>
                      </div>}
                  </div>
                ))}
            </div>
            {!overview.items.some((item) => item.listId === list.id) && (
              <p className="empty-message">
                {fa
                  ? "فهرست خالی است؛ اولین مورد را اضافه کنید."
                  : "This list is empty. Add the first item."}
              </p>
            )}
          </section>
        ))
      ) : (
        <p className="empty-message">
          {fa ? "هنوز فهرستی ندارید." : "No lists yet."}
        </p>
      )}
    </div>
  );
}
