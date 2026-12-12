import Decimal from "decimal.js";
import { Decimal128, ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/src/core/db/client";
import { withMutationReceipt } from "@/src/core/db/mutation";
import { parseDecimal } from "@/src/core/finance/decimal";
import { linkEntitiesInSession } from "@/src/core/relations/service";
import { accountOwned, addTransactionInSession, reverseSourceTransactionInSession,
  transactionSchema } from "@/src/modules/finance/service";
import { fileCollection } from "@/src/modules/files/service";
import { emitAutomationEvent } from "@/src/modules/automations/service";

const id = z.string().regex(/^[0-9a-f]{24}$/i);
const nonnegative = z.string().trim().min(1).max(40).refine((value) => {
  try { return parseDecimal(value).greaterThanOrEqualTo(0); } catch { return false; }
});
const positive = nonnegative.refine((value) => parseDecimal(value).greaterThan(0));
export const instrumentSchema = z.object({ symbol: z.string().trim().min(2).max(30).regex(/^[A-Za-z0-9_-]+$/),
  name: z.string().trim().min(2).max(100), unit: z.string().trim().min(1).max(30),
  currency: z.enum(["IRT", "IRR", "USD", "EUR"]), precision: z.int().min(0).max(12), operationId: z.uuid() });
export const tradeSchema = z.object({ instrumentId: id, accountId: id, side: z.enum(["buy", "sell"]),
  quantity: positive, executedPrice: positive, referencePrice: positive.nullable().default(null),
  fee: nonnegative.default("0"), counterparty: z.string().trim().max(120).nullable().default(null),
  occurredAt: z.iso.datetime(), settlementDueAt: z.iso.datetime().nullable().default(null),
  settlementMode: z.enum(["immediate", "manual"]).default("immediate"), operationId: z.uuid() });
export const tradeCorrectionSchema = tradeSchema.omit({ instrumentId: true, settlementMode: true }).extend({
  expectedVersion: z.int().positive(), reason: z.string().trim().min(3).max(200),
});
export const tradeReceiptSchema = z.object({ fileId: id, expectedVersion: z.int().positive(), operationId: z.uuid() });
export const tradeSettlementSchema = z.object({ amount: positive, expectedVersion: z.int().positive(),
  operationId: z.uuid() });
type Instrument = { _id: ObjectId; ownerId: string; symbol: string; name: string; unit: string;
  currency: "IRT" | "IRR" | "USD" | "EUR"; precision: number; tradeRevision: number;
  createdAt: Date; updatedAt: Date; version: number; schemaVersion: number; deletedAt?: Date };
type TradeSettlement = { id: ObjectId; amount: Decimal128; occurredAt: Date;
  transactionId: ObjectId; sourceRef: string };
type Trade = { _id: ObjectId; ownerId: string; instrumentId: ObjectId; accountId: ObjectId;
  side: "buy" | "sell"; quantity: Decimal128; executedPrice: Decimal128; referencePrice: Decimal128 | null;
  fee: Decimal128; counterparty: string | null; occurredAt: Date; settlementAt: Date | null;
  settlementDueAt: Date | null; settlementMode?: "immediate" | "manual"; settlements?: TradeSettlement[];
  transactionId: ObjectId | null; transactionSourceRef?: string | null; receiptFileId?: ObjectId | null;
  createdAt: Date; updatedAt: Date; version: number; schemaVersion: number };
type TradeCorrection = { _id: ObjectId; ownerId: string; tradeId: ObjectId; reason: string;
  before: Trade; afterTransactionId: ObjectId | null; createdAt: Date; operationId: string };
export const instrumentCollection = () => getDb().collection<Instrument>("instruments");
export const tradeCollection = () => getDb().collection<Trade>("trades");
export const instrumentDto = (item: Instrument) => ({ id: item._id.toHexString(), symbol: item.symbol,
  name: item.name, unit: item.unit, currency: item.currency, precision: item.precision, version: item.version });
function settledEntries(item: Trade, currency: Instrument["currency"]): TradeSettlement[] {
  if (item.settlements) return item.settlements;
  if (!item.transactionId) return [];
  return [{ id: item._id, amount: Decimal128.fromString(cashAmount(item.side,
    new Decimal(item.quantity.toString()), new Decimal(item.executedPrice.toString()),
    new Decimal(item.fee.toString()), currency)), occurredAt: item.settlementAt ?? item.occurredAt,
    transactionId: item.transactionId, sourceRef: item.transactionSourceRef ?? `trade:${item._id.toHexString()}` }];
}
export const tradeDto = (item: Trade, currency: Instrument["currency"]) => {
  const total = new Decimal(cashAmount(item.side, new Decimal(item.quantity.toString()),
    new Decimal(item.executedPrice.toString()), new Decimal(item.fee.toString()), currency));
  const settlements = settledEntries(item, currency);
  const settled = settlements.reduce((sum, entry) => sum.plus(entry.amount.toString()), new Decimal(0));
  return { id: item._id.toHexString(), instrumentId: item.instrumentId.toHexString(),
  accountId: item.accountId.toHexString(), side: item.side, quantity: item.quantity.toString(),
  executedPrice: item.executedPrice.toString(), referencePrice: item.referencePrice?.toString() ?? null,
  fee: item.fee.toString(), counterparty: item.counterparty, occurredAt: item.occurredAt.toISOString(),
  settlementDueAt: item.settlementDueAt?.toISOString() ?? null,
  settlementMode: item.settlementMode ?? "immediate", totalCash: total.toString(),
  settledAmount: settled.toString(), remainingCash: total.minus(settled).toString(),
  settlements: settlements.map((entry) => ({ id: entry.id.toHexString(), amount: entry.amount.toString(),
    occurredAt: entry.occurredAt.toISOString(), transactionId: entry.transactionId.toHexString() })),
  transactionId: item.transactionId?.toHexString() ?? null,
  receiptFileId: item.receiptFileId?.toHexString() ?? null, version: item.version };
};

function cashAmount(side: Trade["side"], quantity: Decimal, price: Decimal, fee: Decimal,
  currency: Instrument["currency"]) {
  const digits = currency === "USD" || currency === "EUR" ? 2 : 0;
  const cash = (side === "buy" ? quantity.times(price).plus(fee) : quantity.times(price).minus(fee))
    .toDecimalPlaces(digits, Decimal.ROUND_HALF_EVEN);
  if (cash.lessThanOrEqualTo(0)) throw new Error("INVALID_CASH_AMOUNT");
  return cash.toFixed(digits);
}

export function calculatePosition(trades: Pick<Trade, "side" | "quantity" | "executedPrice" | "fee" | "referencePrice">[],
  currency: Instrument["currency"]) {
  const digits = currency === "USD" || currency === "EUR" ? 2 : 0;
  let units = new Decimal(0); let cost = new Decimal(0); let realized = new Decimal(0);
  let reference: Decimal | null = null;
  for (const trade of trades) {
    const quantity = new Decimal(trade.quantity.toString());
    const price = new Decimal(trade.executedPrice.toString());
    const fee = new Decimal(trade.fee.toString());
    if (trade.side === "buy") {
      const cash = quantity.times(price).plus(fee).toDecimalPlaces(digits, Decimal.ROUND_HALF_EVEN);
      units = units.plus(quantity); cost = cost.plus(cash);
    } else {
      if (quantity.greaterThan(units)) throw new Error("INSUFFICIENT_HOLDINGS");
      const cash = quantity.times(price).minus(fee).toDecimalPlaces(digits, Decimal.ROUND_HALF_EVEN);
      if (cash.lessThan(0)) throw new Error("FEE_EXCEEDS_PROCEEDS");
      const removedCost = cost.div(units).times(quantity);
      realized = realized.plus(cash).minus(removedCost);
      units = units.minus(quantity); cost = units.isZero() ? new Decimal(0) : cost.minus(removedCost);
    }
    if (trade.referencePrice) reference = new Decimal(trade.referencePrice.toString());
  }
  const averageCost = units.isZero() ? new Decimal(0) : cost.div(units);
  const unrealized = reference ? units.times(reference).minus(cost) : null;
  return { quantity: units.toString(), cost: cost.toDecimalPlaces(digits).toFixed(digits),
    averageCost: averageCost.toString(), realized: realized.toDecimalPlaces(digits).toFixed(digits),
    unrealized: unrealized?.toDecimalPlaces(digits).toFixed(digits) ?? null,
    referencePrice: reference?.toString() ?? null, referenceSource: reference ? "manual" as const : null };
}
export async function createInstrument(ownerId: string, raw: unknown) {
  const input = instrumentSchema.parse(raw);
  return withMutationReceipt(ownerId, input.operationId, "trade.instrument.create", async (session) => {
    const now = new Date();
    const item: Instrument = { _id: new ObjectId(), ownerId, symbol: input.symbol.toUpperCase(),
      name: input.name, unit: input.unit, currency: input.currency, precision: input.precision,
      tradeRevision: 0, createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 };
    await instrumentCollection().insertOne(item, { session });
    return instrumentDto(item);
  });
}
export async function recordTrade(ownerId: string, raw: unknown) {
  const input = tradeSchema.parse(raw);
  return withMutationReceipt(ownerId, input.operationId, "trade.record", async (session) => {
    const instrument = await instrumentCollection().findOne({ _id: new ObjectId(input.instrumentId), ownerId,
      deletedAt: { $exists: false } }, { session });
    if (!instrument) throw new Error("INSTRUMENT_NOT_FOUND");
    const account = await accountOwned(ownerId, input.accountId, session);
    if (!account || account.currency !== instrument.currency) throw new Error("ACCOUNT_CURRENCY_MISMATCH");
    const quantity = parseDecimal(input.quantity);
    if (quantity.decimalPlaces() > instrument.precision) throw new Error("QUANTITY_PRECISION");
    const lock = await instrumentCollection().updateOne({ _id: instrument._id, ownerId,
      tradeRevision: instrument.tradeRevision }, { $inc: { tradeRevision: 1, version: 1 },
      $set: { updatedAt: new Date() } }, { session });
    if (!lock.modifiedCount) throw new Error("TRADE_CONFLICT");
    const now = new Date();
    const tradeId = new ObjectId();
    const totalCash = cashAmount(input.side, quantity, parseDecimal(input.executedPrice),
      parseDecimal(input.fee), instrument.currency);
    const trade: Trade = { _id: tradeId, ownerId, instrumentId: instrument._id, accountId: account._id,
      side: input.side, quantity: Decimal128.fromString(quantity.toString()),
      executedPrice: Decimal128.fromString(parseDecimal(input.executedPrice).toString()),
      referencePrice: input.referencePrice ? Decimal128.fromString(parseDecimal(input.referencePrice).toString()) : null,
      fee: Decimal128.fromString(parseDecimal(input.fee).toString()), counterparty: input.counterparty,
      occurredAt: new Date(input.occurredAt), settlementAt: input.settlementMode === "immediate"
        ? new Date(input.occurredAt) : null,
      settlementDueAt: input.settlementDueAt ? new Date(input.settlementDueAt) : null,
      settlementMode: input.settlementMode, settlements: [], transactionId: null,
      receiptFileId: null,
      transactionSourceRef: null,
      createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 };
    const previous = await tradeCollection().find({ ownerId, instrumentId: instrument._id }, { session })
      .sort({ occurredAt: 1, _id: 1 }).toArray();
    const ordered = [...previous, trade].sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime()
      || a._id.toHexString().localeCompare(b._id.toHexString()));
    calculatePosition(ordered, instrument.currency);
    if (input.settlementMode === "immediate") {
      const sourceRef = `trade:${tradeId.toHexString()}`;
      const txInput = transactionSchema.parse({ kind: input.side === "buy" ? "asset-purchase" : "asset-sale",
        amount: totalCash, accountId: input.accountId, destinationAccountId: null,
        category: `Asset ${instrument.symbol}`, occurredAt: input.occurredAt,
        sourceRef, operationId: input.operationId });
      const tx = await addTransactionInSession(ownerId, txInput, session);
      trade.transactionId = new ObjectId(tx.id);
      trade.transactionSourceRef = sourceRef;
      trade.settlements = [{ id: tradeId, amount: Decimal128.fromString(totalCash),
        occurredAt: new Date(input.occurredAt), transactionId: new ObjectId(tx.id), sourceRef }];
    }
    if (trade.settlementDueAt && input.settlementMode === "manual") await emitAutomationEvent(ownerId, "trade.due",
      `trade:${trade._id.toHexString()}`, trade.version, trade._id, {}, trade.settlementDueAt, session);
    await tradeCollection().insertOne(trade, { session });
    return tradeDto(trade, instrument.currency);
  });
}
export async function attachTradeReceipt(ownerId: string, tradeId: string, raw: unknown) {
  const input = tradeReceiptSchema.parse(raw);
  if (!id.safeParse(tradeId).success) throw new Error("TRADE_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "trade.receipt.attach", async (session) => {
    const trade = await tradeCollection().findOne({ _id: new ObjectId(tradeId), ownerId,
      version: input.expectedVersion }, { session });
    if (!trade) throw new Error("TRADE_NOT_FOUND_OR_CONFLICT");
    const instrument = await instrumentCollection().findOne({ _id: trade.instrumentId, ownerId,
      deletedAt: { $exists: false } }, { session });
    if (!instrument) throw new Error("INSTRUMENT_NOT_FOUND");
    if (trade.receiptFileId) throw new Error("RECEIPT_ALREADY_ATTACHED");
    const file = await fileCollection().findOne({ _id: new ObjectId(input.fileId), ownerId,
      uploadStatus: "ready", mime: { $in: ["application/pdf", "image/png", "image/jpeg"] },
      deletedAt: { $exists: false } }, { session });
    if (!file) throw new Error("RECEIPT_FILE_NOT_FOUND");
    const updated = await tradeCollection().findOneAndUpdate({ _id: trade._id, ownerId,
      version: trade.version }, { $set: { receiptFileId: file._id, updatedAt: new Date() },
      $inc: { version: 1 } }, { session, returnDocument: "after" });
    if (!updated) throw new Error("TRADE_CONFLICT");
    await linkEntitiesInSession(ownerId, { type: "trade", id: tradeId },
      { type: "file", id: input.fileId }, "attachment", session, "tradeReceipt");
    for (const settlement of settledEntries(trade, instrument.currency)) await linkEntitiesInSession(ownerId,
      { type: "transaction", id: settlement.transactionId.toHexString() },
      { type: "file", id: input.fileId }, "attachment", session, "tradeReceipt");
    if (updated.settlementDueAt && tradeDto(updated, instrument.currency).remainingCash !== "0")
      await emitAutomationEvent(ownerId, "trade.due",
      `trade:${tradeId}`, updated.version, updated._id, {}, updated.settlementDueAt, session);
    return tradeDto(updated, instrument.currency);
  });
}
export async function settleTrade(ownerId: string, tradeId: string, raw: unknown) {
  const input = tradeSettlementSchema.parse(raw);
  if (!id.safeParse(tradeId).success) throw new Error("TRADE_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "trade.settle", async (session) => {
    const trade = await tradeCollection().findOne({ _id: new ObjectId(tradeId), ownerId,
      version: input.expectedVersion }, { session });
    if (!trade) throw new Error("TRADE_NOT_FOUND_OR_CONFLICT");
    if (trade.settlementMode !== "manual") throw new Error("TRADE_NOT_MANUALLY_SETTLED");
    const instrument = await instrumentCollection().findOne({ _id: trade.instrumentId, ownerId,
      deletedAt: { $exists: false } }, { session });
    if (!instrument) throw new Error("INSTRUMENT_NOT_FOUND");
    const account = await accountOwned(ownerId, trade.accountId.toHexString(), session);
    if (!account || account.currency !== instrument.currency) throw new Error("ACCOUNT_CURRENCY_MISMATCH");
    const digits = instrument.currency === "USD" || instrument.currency === "EUR" ? 2 : 0;
    const amount = parseDecimal(input.amount);
    if (amount.decimalPlaces() > digits) throw new Error("CURRENCY_PRECISION");
    const total = new Decimal(cashAmount(trade.side, new Decimal(trade.quantity.toString()),
      new Decimal(trade.executedPrice.toString()), new Decimal(trade.fee.toString()), instrument.currency));
    const oldEntries = settledEntries(trade, instrument.currency);
    const settled = oldEntries.reduce((sum, entry) => sum.plus(entry.amount.toString()), new Decimal(0));
    if (amount.greaterThan(total.minus(settled))) throw new Error("SETTLEMENT_EXCEEDS_REMAINING");
    const settlementId = new ObjectId();
    const sourceRef = `trade:${tradeId}:s${settlementId.toHexString()}`;
    const now = new Date();
    const transaction = await addTransactionInSession(ownerId, transactionSchema.parse({
      kind: trade.side === "buy" ? "asset-purchase" : "asset-sale", amount: amount.toString(),
      accountId: trade.accountId.toHexString(), destinationAccountId: null,
      category: `Asset ${instrument.symbol}`, occurredAt: now.toISOString(), sourceRef,
      operationId: input.operationId,
    }), session);
    const entry: TradeSettlement = { id: settlementId, amount: Decimal128.fromString(amount.toString()),
      occurredAt: now, transactionId: new ObjectId(transaction.id), sourceRef };
    const entries = [...oldEntries, entry];
    const first = entries[0];
    const updated = await tradeCollection().findOneAndUpdate({ _id: trade._id, ownerId,
      version: trade.version, settlementMode: "manual" }, { $set: { settlements: entries,
      transactionId: first.transactionId, transactionSourceRef: first.sourceRef,
      settlementAt: settled.plus(amount).equals(total) ? now : null, updatedAt: now },
      $inc: { version: 1 } }, { session, returnDocument: "after" });
    if (!updated) throw new Error("TRADE_CONFLICT");
    if (trade.receiptFileId) await linkEntitiesInSession(ownerId,
      { type: "transaction", id: transaction.id },
      { type: "file", id: trade.receiptFileId.toHexString() }, "attachment", session, "tradeReceipt");
    if (updated.settlementDueAt && settled.plus(amount).lessThan(total))
      await emitAutomationEvent(ownerId, "trade.due", `trade:${tradeId}`, updated.version,
        updated._id, {}, updated.settlementDueAt, session);
    return tradeDto(updated, instrument.currency);
  });
}
export async function correctTrade(ownerId: string, tradeId: string, raw: unknown) {
  const input = tradeCorrectionSchema.parse(raw);
  if (!id.safeParse(tradeId).success) throw new Error("TRADE_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "trade.correct", async (session) => {
    const previous = await tradeCollection().findOne({ _id: new ObjectId(tradeId), ownerId,
      version: input.expectedVersion }, { session });
    if (!previous) throw new Error("TRADE_NOT_FOUND_OR_CONFLICT");
    const instrument = await instrumentCollection().findOne({ _id: previous.instrumentId, ownerId,
      deletedAt: { $exists: false } }, { session });
    if (!instrument) throw new Error("INSTRUMENT_NOT_FOUND");
    const account = await accountOwned(ownerId, input.accountId, session);
    if (!account || account.currency !== instrument.currency) throw new Error("ACCOUNT_CURRENCY_MISMATCH");
    const quantity = parseDecimal(input.quantity);
    if (quantity.decimalPlaces() > instrument.precision) throw new Error("QUANTITY_PRECISION");
    const now = new Date();
    const settlementMode = previous.settlementMode ?? "immediate";
    const oldEntries = settledEntries(previous, instrument.currency);
    const newTotal = new Decimal(cashAmount(input.side, quantity, parseDecimal(input.executedPrice),
      parseDecimal(input.fee), instrument.currency));
    const settled = oldEntries.reduce((sum, entry) => sum.plus(entry.amount.toString()), new Decimal(0));
    if (settlementMode === "manual" && settled.greaterThan(newTotal)) throw new Error("SETTLEMENT_EXCEEDS_TOTAL");
    const replacement: Trade = { ...previous, accountId: account._id, side: input.side,
      quantity: Decimal128.fromString(quantity.toString()),
      executedPrice: Decimal128.fromString(parseDecimal(input.executedPrice).toString()),
      referencePrice: input.referencePrice ? Decimal128.fromString(parseDecimal(input.referencePrice).toString()) : null,
      fee: Decimal128.fromString(parseDecimal(input.fee).toString()), counterparty: input.counterparty,
      occurredAt: new Date(input.occurredAt), settlementDueAt: input.settlementDueAt
        ? new Date(input.settlementDueAt) : null, settlementMode, updatedAt: now,
      version: previous.version + 1 };
    const others = await tradeCollection().find({ ownerId, instrumentId: instrument._id,
      _id: { $ne: previous._id } }, { session }).toArray();
    calculatePosition([...others, replacement].sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime()
      || a._id.toHexString().localeCompare(b._id.toHexString())), instrument.currency);
    const lock = await instrumentCollection().updateOne({ _id: instrument._id, ownerId,
      tradeRevision: instrument.tradeRevision }, { $inc: { tradeRevision: 1, version: 1 },
      $set: { updatedAt: now } }, { session });
    if (!lock.modifiedCount) throw new Error("TRADE_CONFLICT");
    for (const entry of oldEntries) {
      const original = await reverseSourceTransactionInSession(ownerId, entry.transactionId,
        previous.side === "buy" ? "asset-purchase" : "asset-sale", entry.sourceRef, input.reason, session);
      if (!original.accountId.equals(previous.accountId) || original.currency !== instrument.currency ||
        !new Decimal(original.amount.toString()).equals(entry.amount.toString()))
        throw new Error("TRADE_TRANSACTION_MISMATCH");
    }
    const settlementInputs = settlementMode === "immediate"
      ? [{ id: previous._id, amount: Decimal128.fromString(newTotal.toString()),
        occurredAt: replacement.occurredAt }]
      : oldEntries.map((entry) => ({ id: entry.id, amount: entry.amount,
        occurredAt: entry.occurredAt }));
    const nextEntries: TradeSettlement[] = [];
    for (const entry of settlementInputs) {
      const sourceRef = settlementMode === "immediate" ? `trade:${tradeId}:v${replacement.version}`
        : `trade:${tradeId}:v${replacement.version}:s${entry.id.toHexString()}`;
      const transaction = await addTransactionInSession(ownerId, transactionSchema.parse({
        kind: input.side === "buy" ? "asset-purchase" : "asset-sale", amount: entry.amount.toString(),
        accountId: input.accountId, destinationAccountId: null, category: `Asset ${instrument.symbol}`,
        occurredAt: entry.occurredAt.toISOString(), sourceRef, operationId: input.operationId,
      }), session);
      nextEntries.push({ ...entry, transactionId: new ObjectId(transaction.id), sourceRef });
      if (previous.receiptFileId) await linkEntitiesInSession(ownerId,
        { type: "transaction", id: transaction.id },
        { type: "file", id: previous.receiptFileId.toHexString() }, "attachment", session, "tradeReceipt");
    }
    const nextSettled = nextEntries.reduce((sum, entry) => sum.plus(entry.amount.toString()), new Decimal(0));
    const first = nextEntries[0] ?? null;
    const updated = await tradeCollection().findOneAndUpdate({ _id: previous._id, ownerId,
      version: previous.version }, { $set: { accountId: replacement.accountId, side: replacement.side,
      quantity: replacement.quantity, executedPrice: replacement.executedPrice,
      referencePrice: replacement.referencePrice, fee: replacement.fee,
      counterparty: replacement.counterparty, occurredAt: replacement.occurredAt,
      settlementDueAt: replacement.settlementDueAt, settlementMode, settlements: nextEntries,
      settlementAt: nextSettled.equals(newTotal) ? (nextEntries.at(-1)?.occurredAt ?? now) : null,
      transactionId: first?.transactionId ?? null, transactionSourceRef: first?.sourceRef ?? null,
      updatedAt: now }, $inc: { version: 1 } },
    { session, returnDocument: "after" });
    if (!updated) throw new Error("TRADE_CONFLICT");
    if (updated.settlementDueAt && nextSettled.lessThan(newTotal)) await emitAutomationEvent(ownerId, "trade.due",
      `trade:${tradeId}`, updated.version, updated._id, {}, updated.settlementDueAt, session);
    const audit: TradeCorrection = { _id: new ObjectId(), ownerId, tradeId: previous._id,
      reason: input.reason, before: previous, afterTransactionId: first?.transactionId ?? null,
      createdAt: now, operationId: input.operationId };
    await getDb().collection<TradeCorrection>("tradeCorrections").insertOne(audit, { session });
    return tradeDto(updated, instrument.currency);
  });
}
export async function tradesOverview(ownerId: string) {
  const instruments = await instrumentCollection().find({ ownerId, deletedAt: { $exists: false } }).sort({ createdAt: 1 }).limit(50).toArray();
  const positions = await Promise.all(instruments.map(async (instrument) => {
    const trades = await tradeCollection().find({ ownerId, instrumentId: instrument._id })
      .sort({ occurredAt: 1, _id: 1 }).toArray();
    return { ...instrumentDto(instrument), position: calculatePosition(trades, instrument.currency) };
  }));
  const recent = await tradeCollection().find({ ownerId }).sort({ occurredAt: -1, _id: -1 }).limit(50).toArray();
  const currencies = new Map(instruments.map((item) => [item._id.toHexString(), item.currency]));
  const missing = [...new Set(recent.map((item) => item.instrumentId.toHexString()))]
    .filter((instrumentId) => !currencies.has(instrumentId)).map((instrumentId) => new ObjectId(instrumentId));
  if (missing.length) {
    const additional = await instrumentCollection().find({ ownerId, _id: { $in: missing } },
      { projection: { _id: 1, currency: 1 } }).toArray();
    for (const item of additional) currencies.set(item._id.toHexString(), item.currency);
  }
  return { instruments: positions, trades: recent.map((item) => {
    const currency = currencies.get(item.instrumentId.toHexString());
    if (!currency) throw new Error("INSTRUMENT_NOT_FOUND");
    return tradeDto(item, currency);
  }) };
}
