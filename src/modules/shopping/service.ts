import { Decimal128, ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/src/core/db/client";
import { withMutationReceipt } from "@/src/core/db/mutation";
import { parseDecimal } from "@/src/core/finance/decimal";
import { linkEntitiesInSession } from "@/src/core/relations/service";
import { fileCollection } from "@/src/modules/files/service";
import { accountOwned, addTransactionInSession, reverseSourceExpenseInSession,
  transactionCollection, transactionSchema } from "@/src/modules/finance/service";

const id = z.string().regex(/^[0-9a-f]{24}$/i);
const positive = z.string().trim().min(1).max(40).refine((value) => {
  try { return parseDecimal(value).greaterThan(0); } catch { return false; }
});
export const listSchema = z.object({ title: z.string().trim().min(2).max(100),
  currency: z.enum(["IRT", "IRR", "USD", "EUR"]), kind: z.enum(["shopping", "wishlist"]).default("shopping"),
  operationId: z.uuid() });
export const itemSchema = z.object({ title: z.string().trim().min(1).max(160), quantity: positive,
  unit: z.string().trim().min(1).max(30), estimate: positive.nullable().default(null),
  priority: z.enum(["normal", "high"]).default("normal"), operationId: z.uuid() });
export const buySchema = z.object({ actual: positive, accountId: id.nullable(),
  expectedVersion: z.int().positive(), operationId: z.uuid() });
export const correctionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("adjust"), actual: positive, accountId: id.nullable(),
    reason: z.string().trim().min(3).max(200), expectedVersion: z.int().positive(), operationId: z.uuid() }),
  z.object({ action: z.literal("undoPurchase"), reason: z.string().trim().min(3).max(200),
    expectedVersion: z.int().positive(), operationId: z.uuid() }),
]);
export const receiptSchema = z.object({ fileId: id, expectedVersion: z.int().positive(), operationId: z.uuid() });
export const moveSchema = z.object({ targetListId: id, expectedVersion: z.int().positive(), operationId: z.uuid() });
type ShoppingList = { _id: ObjectId; ownerId: string; title: string; currency: "IRT" | "IRR" | "USD" | "EUR";
  kind?: "shopping" | "wishlist";
  status: "active" | "archived"; createdAt: Date; updatedAt: Date; version: number; schemaVersion: number; deletedAt?: Date };
type ShoppingItem = { _id: ObjectId; ownerId: string; listId: ObjectId; title: string; quantity: Decimal128;
  originListId?: ObjectId | null;
  unit: string; estimate: Decimal128 | null; actual: Decimal128 | null; priority: "normal" | "high";
  status: "needed" | "bought"; transactionId: ObjectId | null; createdAt: Date; updatedAt: Date;
  purchaseAccountId?: ObjectId | null; transactionSourceRef?: string | null; receiptFileId?: ObjectId | null;
  version: number; schemaVersion: number; deletedAt?: Date };
type ShoppingCorrection = { _id: ObjectId; ownerId: string; itemId: ObjectId;
  action: "adjust" | "undoPurchase"; reason: string; priorActual: Decimal128 | null;
  actual: Decimal128 | null; priorTransactionId: ObjectId | null; transactionId: ObjectId | null;
  priorReceiptFileId: ObjectId | null; createdAt: Date; operationId: string };
export const listCollection = () => getDb().collection<ShoppingList>("shoppingLists");
export const itemCollection = () => getDb().collection<ShoppingItem>("shoppingItems");
export const listDto = (item: ShoppingList) => ({ id: item._id.toHexString(), title: item.title,
  currency: item.currency, kind: item.kind ?? "shopping", status: item.status, version: item.version });
export const itemDto = (item: ShoppingItem) => ({ id: item._id.toHexString(), listId: item.listId.toHexString(),
  title: item.title, quantity: item.quantity.toString(), unit: item.unit, estimate: item.estimate?.toString() ?? null,
  actual: item.actual?.toString() ?? null, priority: item.priority, status: item.status,
  originListId: item.originListId?.toHexString() ?? null,
  transactionId: item.transactionId?.toHexString() ?? null,
  purchaseAccountId: item.purchaseAccountId?.toHexString() ?? null,
  receiptFileId: item.receiptFileId?.toHexString() ?? null, version: item.version });
function exactListAmount(value: string, currency: ShoppingList["currency"]) {
  const parsed = parseDecimal(value);
  const digits = currency === "USD" || currency === "EUR" ? 2 : 0;
  if (parsed.decimalPlaces() > digits) throw new Error("CURRENCY_PRECISION");
  return Decimal128.fromString(parsed.toFixed(digits));
}
export async function createList(ownerId: string, raw: unknown) {
  const input = listSchema.parse(raw);
  return withMutationReceipt(ownerId, input.operationId, "shopping.list.create", async (session) => {
    const now = new Date();
    const item: ShoppingList = { _id: new ObjectId(), ownerId, title: input.title, currency: input.currency,
      kind: input.kind,
      status: "active", createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 };
    await listCollection().insertOne(item, { session });
    return listDto(item);
  });
}
export async function createItem(ownerId: string, listId: string, raw: unknown) {
  const input = itemSchema.parse(raw);
  if (!id.safeParse(listId).success) throw new Error("LIST_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "shopping.item.create", async (session) => {
    const list = await listCollection().findOne({ _id: new ObjectId(listId), ownerId, status: "active",
      deletedAt: { $exists: false } }, { session });
    if (!list) throw new Error("LIST_NOT_FOUND");
    const now = new Date();
    const item: ShoppingItem = { _id: new ObjectId(), ownerId, listId: list._id, title: input.title,
      quantity: Decimal128.fromString(parseDecimal(input.quantity).toString()), unit: input.unit,
      estimate: input.estimate ? Decimal128.fromString(parseDecimal(input.estimate).toString()) : null,
      actual: null, priority: input.priority, status: "needed", transactionId: null,
      purchaseAccountId: null, transactionSourceRef: null, receiptFileId: null,
      createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 };
    await itemCollection().insertOne(item, { session });
    return itemDto(item);
  });
}
export async function moveWishToShopping(ownerId: string, itemId: string, raw: unknown) {
  const input = moveSchema.parse(raw);
  if (!id.safeParse(itemId).success) throw new Error("ITEM_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "shopping.wish.move", async (session) => {
    const item = await itemCollection().findOne({ _id: new ObjectId(itemId), ownerId,
      deletedAt: { $exists: false } }, { session });
    if (!item || item.version !== input.expectedVersion || item.status !== "needed") throw new Error("ITEM_NOT_FOUND_OR_CONFLICT");
    const [source, target] = await Promise.all([
      listCollection().findOne({ _id: item.listId, ownerId, deletedAt: { $exists: false } }, { session }),
      listCollection().findOne({ _id: new ObjectId(input.targetListId), ownerId,
        status: "active", deletedAt: { $exists: false } }, { session }),
    ]);
    if (!source || source.kind !== "wishlist" || !target || target.kind === "wishlist") throw new Error("INVALID_MOVE");
    if (source.currency !== target.currency) throw new Error("CURRENCY_MISMATCH");
    const updated = await itemCollection().findOneAndUpdate({ _id: item._id, ownerId, version: item.version,
      status: "needed" }, { $set: { listId: target._id, originListId: item.originListId ?? source._id,
      updatedAt: new Date() }, $inc: { version: 1 } }, { session, returnDocument: "after" });
    if (!updated) throw new Error("VERSION_CONFLICT");
    return itemDto(updated);
  });
}
export async function buyItem(ownerId: string, itemId: string, raw: unknown) {
  const input = buySchema.parse(raw);
  if (!id.safeParse(itemId).success) throw new Error("ITEM_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "shopping.item.buy", async (session) => {
    const item = await itemCollection().findOne({ _id: new ObjectId(itemId), ownerId,
      deletedAt: { $exists: false } }, { session });
    if (!item) throw new Error("ITEM_NOT_FOUND");
    if (item.status === "bought") return itemDto(item);
    if (item.version !== input.expectedVersion) throw new Error("VERSION_CONFLICT");
    const list = await listCollection().findOne({ _id: item.listId, ownerId, status: "active",
      deletedAt: { $exists: false } }, { session });
    if (!list) throw new Error("LIST_NOT_FOUND");
    if (list.kind === "wishlist") throw new Error("MOVE_TO_SHOPPING_FIRST");
    const actual = exactListAmount(input.actual, list.currency);
    let transactionId: ObjectId | null = null;
    const transactionSourceRef = input.accountId ? item.version === 1
      ? `shopping:${itemId}` : `shopping:${itemId}:v${item.version + 1}` : null;
    if (input.accountId) {
      const account = await accountOwned(ownerId, input.accountId, session);
      if (!account || account.currency !== list.currency) throw new Error("ACCOUNT_CURRENCY_MISMATCH");
      const transactionInput = transactionSchema.parse({ kind: "expense", amount: input.actual,
        accountId: input.accountId, destinationAccountId: null, category: "Shopping",
        occurredAt: new Date().toISOString(), sourceRef: transactionSourceRef, operationId: input.operationId });
      const transaction = await addTransactionInSession(ownerId, transactionInput, session);
      transactionId = new ObjectId(transaction.id);
    }
    const updated = await itemCollection().findOneAndUpdate({ _id: item._id, ownerId, version: item.version,
      status: "needed" }, { $set: { status: "bought", actual, transactionId,
      purchaseAccountId: input.accountId ? new ObjectId(input.accountId) : null,
      transactionSourceRef, updatedAt: new Date() }, $inc: { version: 1 } }, { session, returnDocument: "after" });
    if (!updated) throw new Error("VERSION_CONFLICT");
    return itemDto(updated);
  });
}
export async function attachReceipt(ownerId: string, itemId: string, raw: unknown) {
  const input = receiptSchema.parse(raw);
  if (!id.safeParse(itemId).success) throw new Error("ITEM_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "shopping.receipt.attach", async (session) => {
    const item = await itemCollection().findOne({ _id: new ObjectId(itemId), ownerId,
      version: input.expectedVersion, status: "bought", deletedAt: { $exists: false } }, { session });
    if (!item) throw new Error("ITEM_NOT_FOUND_OR_CONFLICT");
    if (item.receiptFileId) throw new Error("RECEIPT_ALREADY_ATTACHED");
    const file = await fileCollection().findOne({ _id: new ObjectId(input.fileId), ownerId,
      uploadStatus: "ready", mime: { $in: ["application/pdf", "image/png", "image/jpeg"] },
      deletedAt: { $exists: false } }, { session });
    if (!file) throw new Error("RECEIPT_FILE_NOT_FOUND");
    const updated = await itemCollection().findOneAndUpdate({ _id: item._id, ownerId,
      version: item.version, status: "bought" }, { $set: { receiptFileId: file._id, updatedAt: new Date() },
      $inc: { version: 1 } }, { session, returnDocument: "after" });
    if (!updated) throw new Error("VERSION_CONFLICT");
    await linkEntitiesInSession(ownerId, { type: "shoppingItem", id: itemId },
      { type: "file", id: input.fileId }, "attachment", session, "shoppingReceipt");
    if (item.transactionId) await linkEntitiesInSession(ownerId,
      { type: "transaction", id: item.transactionId.toHexString() },
      { type: "file", id: input.fileId }, "attachment", session, "shoppingReceipt");
    return itemDto(updated);
  });
}
export async function correctBoughtItem(ownerId: string, itemId: string, raw: unknown) {
  const input = correctionSchema.parse(raw);
  if (!id.safeParse(itemId).success) throw new Error("ITEM_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "shopping.item.correct", async (session) => {
    const item = await itemCollection().findOne({ _id: new ObjectId(itemId), ownerId,
      version: input.expectedVersion, status: "bought", deletedAt: { $exists: false } }, { session });
    if (!item) throw new Error("ITEM_NOT_FOUND_OR_CONFLICT");
    const list = await listCollection().findOne({ _id: item.listId, ownerId, deletedAt: { $exists: false } }, { session });
    if (!list || list.kind === "wishlist") throw new Error("LIST_NOT_FOUND");
    const actual = input.action === "adjust" ? exactListAmount(input.actual, list.currency) : null;
    const targetAccountId = input.action === "adjust" ? input.accountId : null;
    if (targetAccountId) {
      const account = await accountOwned(ownerId, targetAccountId, session);
      if (!account || account.currency !== list.currency) throw new Error("ACCOUNT_CURRENCY_MISMATCH");
    }
    if (input.action === "adjust" && item.actual?.toString() === actual?.toString() &&
      (item.purchaseAccountId?.toHexString() ?? null) === targetAccountId &&
      (!item.transactionId || !!item.purchaseAccountId)) throw new Error("NO_CHANGE");
    let occurredAt = new Date();
    if (item.transactionId) {
      const prior = await reverseSourceExpenseInSession(ownerId, item.transactionId,
        item.transactionSourceRef ?? `shopping:${itemId}`, input.reason, session);
      if (prior.currency !== list.currency || !item.actual ||
        !parseDecimal(prior.amount.toString()).equals(item.actual.toString()) ||
        (item.purchaseAccountId && !prior.accountId.equals(item.purchaseAccountId)))
        throw new Error("SOURCE_TRANSACTION_MISMATCH");
      occurredAt = prior.occurredAt;
    }
    let transactionId: ObjectId | null = null;
    let transactionSourceRef: string | null = null;
    if (targetAccountId && actual) {
      transactionSourceRef = `shopping:${itemId}:v${item.version + 1}`;
      const transaction = await addTransactionInSession(ownerId, transactionSchema.parse({ kind: "expense",
        amount: actual.toString(), accountId: targetAccountId, destinationAccountId: null,
        category: "Shopping", occurredAt: occurredAt.toISOString(), sourceRef: transactionSourceRef,
        operationId: input.operationId }), session);
      transactionId = new ObjectId(transaction.id);
    }
    const now = new Date();
    const updated = await itemCollection().findOneAndUpdate({ _id: item._id, ownerId,
      version: item.version, status: "bought" }, { $set: { status: input.action === "adjust" ? "bought" : "needed",
      actual, transactionId, transactionSourceRef,
      receiptFileId: input.action === "adjust" ? item.receiptFileId ?? null : null,
      purchaseAccountId: targetAccountId ? new ObjectId(targetAccountId) : null, updatedAt: now },
      $inc: { version: 1 } }, { session, returnDocument: "after" });
    if (!updated) throw new Error("VERSION_CONFLICT");
    if (transactionId && item.receiptFileId) await linkEntitiesInSession(ownerId,
      { type: "transaction", id: transactionId.toHexString() },
      { type: "file", id: item.receiptFileId.toHexString() }, "attachment", session, "shoppingReceipt");
    const correction: ShoppingCorrection = { _id: new ObjectId(), ownerId, itemId: item._id,
      action: input.action, reason: input.reason, priorActual: item.actual,
      actual, priorTransactionId: item.transactionId, transactionId,
      priorReceiptFileId: item.receiptFileId ?? null, createdAt: now,
      operationId: input.operationId };
    await getDb().collection<ShoppingCorrection>("shoppingCorrections").insertOne(correction, { session });
    return itemDto(updated);
  });
}
export async function undoUnpaidItem(ownerId: string, itemId: string, expectedVersion: number, operationId: string) {
  if (!id.safeParse(itemId).success) throw new Error("ITEM_NOT_FOUND");
  return withMutationReceipt(ownerId, operationId, "shopping.item.undo", async (session) => {
    const item = await itemCollection().findOne({ _id: new ObjectId(itemId), ownerId, version: expectedVersion,
      status: "bought", deletedAt: { $exists: false } }, { session });
    if (!item) throw new Error("ITEM_NOT_FOUND_OR_CONFLICT");
    if (item.transactionId) throw new Error("FINANCIAL_CORRECTION_REQUIRED");
    if (item.receiptFileId) throw new Error("RECEIPT_CORRECTION_REQUIRED");
    const updated = await itemCollection().findOneAndUpdate({ _id: item._id, ownerId, version: item.version },
      { $set: { status: "needed", actual: null, updatedAt: new Date() }, $inc: { version: 1 } },
      { session, returnDocument: "after" });
    if (!updated) throw new Error("VERSION_CONFLICT");
    return itemDto(updated);
  });
}
export async function shoppingOverview(ownerId: string) {
  const lists = await listCollection().find({ ownerId, deletedAt: { $exists: false } }).sort({ updatedAt: -1 }).limit(50).toArray();
  const items = await itemCollection().find({ ownerId, listId: { $in: lists.map((item) => item._id) },
    deletedAt: { $exists: false } }).sort({ createdAt: 1 }).limit(500).toArray();
  const legacyIds = items.filter((item) => item.transactionId && !item.purchaseAccountId)
    .map((item) => item.transactionId!);
  const legacyTransactions = legacyIds.length ? await transactionCollection().find({ ownerId,
    _id: { $in: legacyIds }, kind: "expense" }).toArray() : [];
  const legacyAccounts = new Map(legacyTransactions.map((transaction) =>
    [transaction._id.toHexString(), transaction.accountId.toHexString()]));
  return { lists: lists.map(listDto), items: items.map((item) => ({ ...itemDto(item),
    purchaseAccountId: item.purchaseAccountId?.toHexString()
      ?? (item.transactionId ? legacyAccounts.get(item.transactionId.toHexString()) : null) ?? null })) };
}
