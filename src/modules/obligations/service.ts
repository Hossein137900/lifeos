import Decimal from "decimal.js";
import { Decimal128, ObjectId, type ClientSession } from "mongodb";
import { z } from "zod";
import { getDb, getMongoClient } from "@/src/core/db/client";
import { withMutationReceipt } from "@/src/core/db/mutation";
import { parseDecimal } from "@/src/core/finance/decimal";
import { validDateOnly, dateMinusDays, localDate } from "@/src/core/time/local-date";
import { occurrencesBetween, resolveLocalDateTime } from "@/src/core/time/recurrence";
import { getPreferences } from "@/src/design/preferences";
import { accountOwned, addTransactionInSession, reverseSourceTransactionInSession,
  transactionCollection, transactionSchema } from "@/src/modules/finance/service";
import { reminderCollection, type ReminderDocument } from "@/src/modules/notifications/service";
import { fileCollection } from "@/src/modules/files/service";
import { linkEntitiesInSession } from "@/src/core/relations/service";

const id = z.string().regex(/^[0-9a-f]{24}$/i);
const date = z.string().refine(validDateOnly);
const positive = z.string().trim().min(1).max(40).refine((value) => {
  try { return parseDecimal(value).greaterThan(0); } catch { return false; }
});
const nonnegative = z.string().trim().min(1).max(40).refine((value) => {
  try { return parseDecimal(value).greaterThanOrEqualTo(0); } catch { return false; }
});
export const obligationSchema = z.object({ kind: z.enum(["installment-purchase", "loan-borrowed", "loan-lent", "bill", "subscription"]),
  title: z.string().trim().min(2).max(120), currency: z.enum(["IRT", "IRR", "USD", "EUR"]),
  amount: positive, counterparty: z.string().trim().max(120).nullable().default(null),
  firstDueDate: date, frequency: z.enum(["once", "monthly"]), calendar: z.enum(["gregorian", "persian"]),
  monthEndPolicy: z.enum(["skip", "last-day"]), untilDate: date.nullable().default(null), operationId: z.uuid() })
  .refine((input) => !input.untilDate || input.untilDate >= input.firstDueDate, "INVALID_SCHEDULE");
export const paymentSchema = z.object({ amount: positive, fee: nonnegative.default("0"),
  interest: nonnegative.default("0"), accountId: id, expectedVersion: z.int().positive(), operationId: z.uuid() });
export const paymentReceiptSchema = z.object({ fileId: id, expectedVersion: z.int().positive(), operationId: z.uuid() });
export const paymentCorrectionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("adjust"), amount: positive, fee: nonnegative.optional(),
    interest: nonnegative.optional(), accountId: id,
    reason: z.string().trim().min(3).max(200), expectedVersion: z.int().positive(), operationId: z.uuid() }),
  z.object({ action: z.literal("void"), reason: z.string().trim().min(3).max(200),
    expectedVersion: z.int().positive(), operationId: z.uuid() }),
]);
export const obligationActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("cancel"), expectedVersion: z.int().positive(), operationId: z.uuid() }),
  z.object({ action: z.literal("forgive"), expectedVersion: z.int().positive(), operationId: z.uuid() }),
  z.object({ action: z.literal("renew"), untilDate: z.iso.date(),
    expectedVersion: z.int().positive(), operationId: z.uuid() }),
]);
type Obligation = { _id: ObjectId; ownerId: string; kind: z.output<typeof obligationSchema>["kind"];
  title: string; currency: "IRT" | "IRR" | "USD" | "EUR"; principal: Decimal128; counterparty: string | null;
  firstDueDate: string; frequency: "once" | "monthly"; calendar: "gregorian" | "persian";
  monthEndPolicy: "skip" | "last-day"; untilDate: string | null; materializedThrough: string; timezone: string;
  status: "active" | "cancelled" | "forgiven"; createdAt: Date; updatedAt: Date; version: number; schemaVersion: number };
type Occurrence = { _id: ObjectId; ownerId: string; obligationId: ObjectId; dueDate: string;
  amount: Decimal128; paidAmount: Decimal128; status: "due" | "paid" | "cancelled" | "forgiven";
  createdAt: Date; updatedAt: Date; version: number; schemaVersion: number };
type Payment = { _id: ObjectId; ownerId: string; occurrenceId: ObjectId; amount: Decimal128;
  paidAt: Date; transactionId: ObjectId; fee: Decimal128; interest: Decimal128;
  accountId?: ObjectId | null; transactionSourceRef?: string | null;
  receiptFileId?: ObjectId | null;
  voidedAt?: Date; voidReason?: string;
  createdAt: Date; updatedAt: Date; version: number; schemaVersion: number };
type PaymentCorrection = { _id: ObjectId; ownerId: string; paymentId: ObjectId;
  action: "adjust" | "void"; reason: string; before: Payment;
  afterTransactionId: ObjectId | null; createdAt: Date; operationId: string };
export const obligationCollection = () => getDb().collection<Obligation>("obligations");
export const occurrenceCollection = () => getDb().collection<Occurrence>("paymentOccurrences");
export const paymentCollection = () => getDb().collection<Payment>("payments");
export const obligationDto = (item: Obligation) => ({ id: item._id.toHexString(), kind: item.kind,
  title: item.title, currency: item.currency, amount: item.principal.toString(), counterparty: item.counterparty,
  firstDueDate: item.firstDueDate, frequency: item.frequency, calendar: item.calendar,
  monthEndPolicy: item.monthEndPolicy, untilDate: item.untilDate, status: item.status, version: item.version });
export const occurrenceDto = (item: Occurrence) => ({ id: item._id.toHexString(), obligationId: item.obligationId.toHexString(),
  dueDate: item.dueDate, amount: item.amount.toString(), paidAmount: item.paidAmount.toString(),
  remaining: new Decimal(item.amount.toString()).minus(item.paidAmount.toString()).toString(),
  status: item.status, version: item.version });
export const paymentDto = (item: Payment) => ({ id: item._id.toHexString(), occurrenceId: item.occurrenceId.toHexString(),
  amount: item.amount.toString(), fee: item.fee.toString(), interest: item.interest.toString(),
  paidAt: item.paidAt.toISOString(),
  accountId: item.accountId?.toHexString() ?? null, transactionId: item.transactionId.toHexString(),
  receiptFileId: item.receiptFileId?.toHexString() ?? null,
  voidedAt: item.voidedAt?.toISOString() ?? null, version: item.version });
function paymentKind(kind: Obligation["kind"]): z.infer<typeof transactionSchema>["kind"] {
  return kind === "loan-lent" ? "loan-receipt" :
    kind === "bill" || kind === "subscription" ? "expense" : "loan-principal";
}
function cash(value: string, currency: Obligation["currency"]) {
  const parsed = parseDecimal(value);
  const digits = currency === "USD" || currency === "EUR" ? 2 : 0;
  if (parsed.decimalPlaces() > digits) throw new Error("CURRENCY_PRECISION");
  return Decimal128.fromString(parsed.toFixed(digits));
}
function paymentCash(kind: Obligation["kind"], principal: Decimal128, fee: Decimal128,
  interest: Decimal128, currency: Obligation["currency"]) {
  const amount = new Decimal(principal.toString()).plus(interest.toString());
  const total = kind === "loan-lent" ? amount.minus(fee.toString()) : amount.plus(fee.toString());
  if (total.lessThanOrEqualTo(0)) throw new Error("INVALID_PAYMENT_TOTAL");
  return cash(total.toString(), currency);
}
function paymentComponents(kind: Obligation["kind"], principal: Decimal128, fee: Decimal128,
  interest: Decimal128, total: Decimal128) {
  if (kind === "bill" || kind === "subscription") return { principal: "0",
    consumerExpense: total.toString(), consumerIncome: "0" };
  if (kind === "loan-lent") return { principal: principal.toString(),
    consumerExpense: fee.toString(), consumerIncome: interest.toString() };
  return { principal: principal.toString(),
    consumerExpense: new Decimal(fee.toString()).plus(interest.toString()).toString(), consumerIncome: "0" };
}
function dueDates(item: Obligation, from: string, through: string) {
  if (item.frequency === "once") return item.firstDueDate >= from && item.firstDueDate <= through ? [item.firstDueDate] : [];
  return occurrencesBetween({ startDate: item.firstDueDate, calendar: item.calendar, frequency: "monthly",
    interval: 1, weekdays: [], monthEndPolicy: item.monthEndPolicy, untilDate: item.untilDate },
  from, through);
}
async function materialize(item: Obligation, from: string, through: string, session: ClientSession) {
  const now = new Date();
  for (const dueDate of dueDates(item, from, through)) {
    const occurrence = await occurrenceCollection().findOneAndUpdate({ ownerId: item.ownerId, obligationId: item._id, dueDate },
      { $setOnInsert: { _id: new ObjectId(), ownerId: item.ownerId, obligationId: item._id, dueDate,
        amount: item.principal, paidAmount: Decimal128.fromString("0"), status: "due", createdAt: now,
        updatedAt: now, version: 1, schemaVersion: 1 } }, { upsert: true, session, returnDocument: "after" });
    if (!occurrence) throw new Error("OCCURRENCE_CREATE_FAILED");
    const dueAt = resolveLocalDateTime(dueDate, "09:00", item.timezone).instant;
    const reminder: ReminderDocument = { _id: new ObjectId(), ownerId: item.ownerId,
      title: item.title, message: `${item.principal.toString()} ${item.currency}`,
      dueAt: dueAt > now ? dueAt : now, sourceType: "paymentOccurrence", sourceId: occurrence._id,
      sourceRef: `obligation:${occurrence._id.toHexString()}`, status: "queued", leaseUntil: null,
      attempts: 0, maxAttempts: 5, lastErrorCode: null, createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 };
    await reminderCollection().updateOne({ ownerId: item.ownerId, sourceRef: reminder.sourceRef },
      { $setOnInsert: reminder }, { upsert: true, session });
  }
}
export async function createObligation(ownerId: string, raw: unknown) {
  const input = obligationSchema.parse(raw);
  const preferences = await getPreferences(ownerId);
  return withMutationReceipt(ownerId, input.operationId, "obligation.create", async (session) => {
    const now = new Date();
    const through = input.frequency === "once" ? input.firstDueDate :
      dateMinusDays(input.firstDueDate, -179);
    const item: Obligation = { _id: new ObjectId(), ownerId, kind: input.kind, title: input.title,
      currency: input.currency, principal: cash(input.amount, input.currency), counterparty: input.counterparty,
      firstDueDate: input.firstDueDate, frequency: input.frequency, calendar: input.calendar,
      monthEndPolicy: input.monthEndPolicy, untilDate: input.untilDate, materializedThrough: through,
      timezone: preferences.timezone, status: "active", createdAt: now, updatedAt: now,
      version: 1, schemaVersion: 1 };
    await obligationCollection().insertOne(item, { session });
    await materialize(item, item.firstDueDate, through, session);
    return obligationDto(item);
  });
}
export async function payOccurrence(ownerId: string, occurrenceId: string, raw: unknown) {
  const input = paymentSchema.parse(raw);
  if (!ObjectId.isValid(occurrenceId)) throw new Error("OCCURRENCE_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "obligation.pay", async (session) => {
    const occurrence = await occurrenceCollection().findOne({ _id: new ObjectId(occurrenceId), ownerId,
      status: "due", version: input.expectedVersion }, { session });
    if (!occurrence) throw new Error("OCCURRENCE_NOT_FOUND_OR_CONFLICT");
    const item = await obligationCollection().findOne({ _id: occurrence.obligationId, ownerId, status: "active" }, { session });
    if (!item) throw new Error("OBLIGATION_NOT_FOUND");
    const amount = cash(input.amount, item.currency);
    const fee = cash(input.fee, item.currency);
    const interest = cash(input.interest, item.currency);
    const cashTotal = paymentCash(item.kind, amount, fee, interest, item.currency);
    const remaining = new Decimal(occurrence.amount.toString()).minus(occurrence.paidAmount.toString());
    if (new Decimal(amount.toString()).greaterThan(remaining)) throw new Error("PAYMENT_EXCEEDS_REMAINING");
    const account = await accountOwned(ownerId, input.accountId, session);
    if (!account || account.currency !== item.currency) throw new Error("ACCOUNT_CURRENCY_MISMATCH");
    const paymentId = new ObjectId();
    const kind = paymentKind(item.kind);
    const txInput = transactionSchema.parse({ kind, amount: cashTotal.toString(), accountId: input.accountId,
      destinationAccountId: null, category: item.title, occurredAt: new Date().toISOString(),
      sourceRef: `payment:${paymentId.toHexString()}`, operationId: input.operationId });
    const tx = await addTransactionInSession(ownerId, txInput, session,
      paymentComponents(item.kind, amount, fee, interest, cashTotal));
    const now = new Date();
    const payment: Payment = { _id: paymentId, ownerId, occurrenceId: occurrence._id, amount, paidAt: now,
      transactionId: new ObjectId(tx.id), fee, interest,
      accountId: account._id, transactionSourceRef: `payment:${paymentId.toHexString()}`,
      createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 };
    await paymentCollection().insertOne(payment, { session });
    const paidAmount = new Decimal(occurrence.paidAmount.toString()).plus(amount.toString());
    const left = new Decimal(occurrence.amount.toString()).minus(paidAmount);
    const updated = await occurrenceCollection().findOneAndUpdate({ _id: occurrence._id, ownerId,
      version: occurrence.version, status: "due" }, { $set: { paidAmount: Decimal128.fromString(paidAmount.toString()),
      status: left.isZero() ? "paid" : "due", updatedAt: now }, $inc: { version: 1 } },
    { session, returnDocument: "after" });
    if (!updated) throw new Error("VERSION_CONFLICT");
    await reminderCollection().updateOne({ ownerId, sourceRef: `obligation:${occurrenceId}`, status: "queued" },
      { $set: { status: left.isZero() ? "cancelled" : "queued", message: `${left.toString()} ${item.currency}`,
        updatedAt: now }, $inc: { version: 1 } }, { session });
    return { occurrence: occurrenceDto(updated), paymentId: paymentId.toHexString(), transactionId: tx.id };
  });
}
export async function correctPayment(ownerId: string, paymentId: string, raw: unknown) {
  const input = paymentCorrectionSchema.parse(raw);
  if (!id.safeParse(paymentId).success) throw new Error("PAYMENT_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "obligation.payment.correct", async (session) => {
    const payment = await paymentCollection().findOne({ _id: new ObjectId(paymentId), ownerId,
      version: input.expectedVersion, voidedAt: { $exists: false } }, { session });
    if (!payment) throw new Error("PAYMENT_NOT_FOUND_OR_CONFLICT");
    const occurrence = await occurrenceCollection().findOne({ _id: payment.occurrenceId, ownerId,
      status: { $in: ["due", "paid"] } }, { session });
    if (!occurrence) throw new Error("OCCURRENCE_NOT_FOUND_OR_CONFLICT");
    const obligation = await obligationCollection().findOne({ _id: occurrence.obligationId, ownerId,
      status: "active" }, { session });
    if (!obligation) throw new Error("OBLIGATION_NOT_FOUND");
    const amount = input.action === "adjust" ? cash(input.amount, obligation.currency) : null;
    const fee = input.action === "adjust" ? cash(input.fee ?? payment.fee.toString(), obligation.currency) : null;
    const interest = input.action === "adjust" ? cash(input.interest ?? payment.interest.toString(), obligation.currency) : null;
    const cashTotal = amount && fee && interest
      ? paymentCash(obligation.kind, amount, fee, interest, obligation.currency) : null;
    const accountId = input.action === "adjust" ? input.accountId : null;
    if (accountId) {
      const account = await accountOwned(ownerId, accountId, session);
      if (!account || account.currency !== obligation.currency) throw new Error("ACCOUNT_CURRENCY_MISMATCH");
    }
    const newPaid = new Decimal(occurrence.paidAmount.toString()).minus(payment.amount.toString())
      .plus(amount?.toString() ?? "0");
    if (newPaid.lessThan(0) || newPaid.greaterThan(occurrence.amount.toString()))
      throw new Error("PAYMENT_EXCEEDS_REMAINING");
    if (amount && new Decimal(amount.toString()).equals(payment.amount.toString()) &&
      fee?.toString() === payment.fee.toString() && interest?.toString() === payment.interest.toString() &&
      payment.accountId?.toHexString() === accountId) throw new Error("NO_CHANGE");
    const original = await reverseSourceTransactionInSession(ownerId, payment.transactionId,
      paymentKind(obligation.kind), payment.transactionSourceRef ?? `payment:${paymentId}`,
      input.reason, session);
    const oldTotal = paymentCash(obligation.kind, payment.amount, payment.fee,
      payment.interest, obligation.currency);
    if (original.currency !== obligation.currency ||
      !new Decimal(original.amount.toString()).equals(oldTotal.toString()) ||
      (payment.accountId && !original.accountId.equals(payment.accountId)))
      throw new Error("SOURCE_TRANSACTION_MISMATCH");
    const now = new Date();
    let nextTransactionId: ObjectId | null = null;
    const sourceRef = amount ? `payment:${paymentId}:v${payment.version + 1}` : null;
    if (amount && fee && interest && cashTotal && accountId) {
      const transaction = await addTransactionInSession(ownerId, transactionSchema.parse({
        kind: paymentKind(obligation.kind), amount: cashTotal.toString(), accountId,
        destinationAccountId: null, category: obligation.title,
        occurredAt: original.occurredAt.toISOString(), sourceRef, operationId: input.operationId,
      }), session, paymentComponents(obligation.kind, amount, fee, interest, cashTotal));
      nextTransactionId = new ObjectId(transaction.id);
      if (payment.receiptFileId) await linkEntitiesInSession(ownerId,
        { type: "transaction", id: transaction.id },
        { type: "file", id: payment.receiptFileId.toHexString() }, "attachment", session, "paymentReceipt");
    }
    const updatedPayment = await paymentCollection().findOneAndUpdate({ _id: payment._id, ownerId,
      version: payment.version, voidedAt: { $exists: false } },
    { $set: { ...(amount ? { amount, fee: fee!, interest: interest!, accountId: new ObjectId(accountId!),
      transactionId: nextTransactionId!, transactionSourceRef: sourceRef } :
      { voidedAt: now, voidReason: input.reason }), updatedAt: now }, $inc: { version: 1 } },
    { session, returnDocument: "after" });
    if (!updatedPayment) throw new Error("PAYMENT_NOT_FOUND_OR_CONFLICT");
    const remaining = new Decimal(occurrence.amount.toString()).minus(newPaid);
    const updatedOccurrence = await occurrenceCollection().findOneAndUpdate({ _id: occurrence._id, ownerId,
      version: occurrence.version, status: { $in: ["due", "paid"] } },
    { $set: { paidAmount: Decimal128.fromString(newPaid.toString()),
      status: remaining.isZero() ? "paid" : "due", updatedAt: now }, $inc: { version: 1 } },
    { session, returnDocument: "after" });
    if (!updatedOccurrence) throw new Error("OCCURRENCE_NOT_FOUND_OR_CONFLICT");
    const dueAt = resolveLocalDateTime(occurrence.dueDate, "09:00", obligation.timezone).instant;
    await reminderCollection().updateOne({ ownerId, sourceRef: `obligation:${occurrence._id.toHexString()}` },
      { $set: { status: remaining.isZero() ? "cancelled" : "queued", message: `${remaining.toString()} ${obligation.currency}`,
        dueAt: dueAt > now ? dueAt : now, leaseUntil: null, attempts: 0, updatedAt: now },
        $inc: { version: 1 } }, { session });
    const audit: PaymentCorrection = { _id: new ObjectId(), ownerId, paymentId: payment._id,
      action: input.action, reason: input.reason, before: payment,
      afterTransactionId: nextTransactionId, createdAt: now, operationId: input.operationId };
    await getDb().collection<PaymentCorrection>("paymentCorrections").insertOne(audit, { session });
    return { occurrence: occurrenceDto(updatedOccurrence), payment: paymentDto(updatedPayment) };
  });
}
export async function attachPaymentReceipt(ownerId: string, paymentId: string, raw: unknown) {
  const input = paymentReceiptSchema.parse(raw);
  if (!id.safeParse(paymentId).success) throw new Error("PAYMENT_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "obligation.payment.receipt.attach", async (session) => {
    const payment = await paymentCollection().findOne({ _id: new ObjectId(paymentId), ownerId,
      version: input.expectedVersion, voidedAt: { $exists: false } }, { session });
    if (!payment) throw new Error("PAYMENT_NOT_FOUND_OR_CONFLICT");
    if (payment.receiptFileId) throw new Error("RECEIPT_ALREADY_ATTACHED");
    const file = await fileCollection().findOne({ _id: new ObjectId(input.fileId), ownerId,
      uploadStatus: "ready", mime: { $in: ["application/pdf", "image/png", "image/jpeg"] },
      deletedAt: { $exists: false } }, { session });
    if (!file) throw new Error("RECEIPT_FILE_NOT_FOUND");
    const updated = await paymentCollection().findOneAndUpdate({ _id: payment._id, ownerId,
      version: payment.version, voidedAt: { $exists: false } },
    { $set: { receiptFileId: file._id, updatedAt: new Date() }, $inc: { version: 1 } },
    { session, returnDocument: "after" });
    if (!updated) throw new Error("PAYMENT_NOT_FOUND_OR_CONFLICT");
    await linkEntitiesInSession(ownerId, { type: "payment", id: paymentId },
      { type: "file", id: input.fileId }, "attachment", session, "paymentReceipt");
    await linkEntitiesInSession(ownerId,
      { type: "transaction", id: payment.transactionId.toHexString() },
      { type: "file", id: input.fileId }, "attachment", session, "paymentReceipt");
    return paymentDto(updated);
  });
}
export async function changeObligation(ownerId: string, idString: string, raw: unknown) {
  const input = obligationActionSchema.parse(raw);
  if (!ObjectId.isValid(idString)) throw new Error("OBLIGATION_NOT_FOUND");
  if (input.action === "renew") return withMutationReceipt(ownerId, input.operationId,
    "obligation.renew", async (session) => {
      const current = await obligationCollection().findOne({ _id: new ObjectId(idString), ownerId,
        status: "active", frequency: "monthly", version: input.expectedVersion }, { session });
      if (!current) throw new Error("OBLIGATION_NOT_FOUND_OR_CONFLICT");
      if (!current.untilDate || input.untilDate <= current.untilDate) throw new Error("INVALID_RENEWAL_DATE");
      if (Date.parse(`${input.untilDate}T00:00:00.000Z`) - Date.parse(`${current.untilDate}T00:00:00.000Z`)
        > 366 * 86400000) throw new Error("RENEWAL_TOO_LONG");
      const now = new Date();
      const horizon = dateMinusDays(localDate(now, current.timezone), -179);
      const materializedThrough = horizon > current.materializedThrough ? horizon : current.materializedThrough;
      const updated = await obligationCollection().findOneAndUpdate({ _id: current._id, ownerId,
        status: "active", version: current.version },
      { $set: { untilDate: input.untilDate, materializedThrough, updatedAt: now },
        $inc: { version: 1 } }, { session, returnDocument: "after" });
      if (!updated) throw new Error("OBLIGATION_NOT_FOUND_OR_CONFLICT");
      const through = input.untilDate < materializedThrough ? input.untilDate : materializedThrough;
      for (let from = dateMinusDays(current.untilDate, -1); from <= through;) {
        const chunkEnd = dateMinusDays(from, -179);
        const end = chunkEnd < through ? chunkEnd : through;
        await materialize(updated, from, end, session);
        from = dateMinusDays(end, -1);
      }
      return obligationDto(updated);
    });
  return withMutationReceipt(ownerId, input.operationId, "obligation.change", async (session) => {
    const now = new Date();
    const item = await obligationCollection().findOneAndUpdate({ _id: new ObjectId(idString), ownerId,
      status: "active", version: input.expectedVersion }, { $set: { status: input.action === "cancel" ? "cancelled" : "forgiven",
      updatedAt: now }, $inc: { version: 1 } }, { session, returnDocument: "after" });
    if (!item) throw new Error("OBLIGATION_NOT_FOUND_OR_CONFLICT");
    const due = await occurrenceCollection().find({ ownerId, obligationId: item._id, status: "due" }, { session }).toArray();
    await occurrenceCollection().updateMany({ ownerId, obligationId: item._id, status: "due" },
      { $set: { status: input.action === "cancel" ? "cancelled" : "forgiven", updatedAt: now },
        $inc: { version: 1 } }, { session });
    await reminderCollection().updateMany({ ownerId, sourceType: "paymentOccurrence",
      sourceId: { $in: due.map((value) => value._id) }, status: "queued" },
    { $set: { status: "cancelled", updatedAt: now }, $inc: { version: 1 } }, { session });
    return obligationDto(item);
  });
}
export async function obligationsOverview(ownerId: string) {
  const items = await obligationCollection().find({ ownerId }).sort({ updatedAt: -1 }).limit(50).toArray();
  const occurrences = await occurrenceCollection().find({ ownerId, obligationId: { $in: items.map((item) => item._id) } })
    .sort({ dueDate: 1 }).limit(500).toArray();
  const payments = occurrences.length ? await paymentCollection().find({ ownerId,
    occurrenceId: { $in: occurrences.map((item) => item._id) } }).sort({ paidAt: -1 }).limit(500).toArray() : [];
  const legacyIds = payments.filter((item) => !item.accountId).map((item) => item.transactionId);
  const legacyTransactions = legacyIds.length ? await transactionCollection().find({ ownerId,
    _id: { $in: legacyIds } }).toArray() : [];
  const accounts = new Map(legacyTransactions.map((transaction) =>
    [transaction._id.toHexString(), transaction.accountId.toHexString()]));
  return { obligations: items.map(obligationDto), occurrences: occurrences.map(occurrenceDto),
    payments: payments.map((item) => ({ ...paymentDto(item),
      accountId: item.accountId?.toHexString() ?? accounts.get(item.transactionId.toHexString()) ?? null })) };
}
export async function extendOneObligation(now = new Date()) {
  const today = now.toISOString().slice(0, 10);
  const threshold = dateMinusDays(today, -30);
  const item = await obligationCollection().findOne({ status: "active", frequency: "monthly",
    materializedThrough: { $lte: threshold } }, { sort: { materializedThrough: 1 } });
  if (!item) return false;
  const localToday = localDate(now, item.timezone);
  const through = dateMinusDays(localToday, -179);
  if (through <= item.materializedThrough) return false;
  const session = getMongoClient().startSession();
  try { await session.withTransaction(async () => {
    const changed = await obligationCollection().updateOne({ _id: item._id, ownerId: item.ownerId,
      version: item.version, status: "active" }, { $set: { materializedThrough: through,
      updatedAt: now }, $inc: { version: 1 } }, { session });
    if (!changed.modifiedCount) return;
    await materialize(item, dateMinusDays(item.materializedThrough, -1), through, session);
  }); return true; } finally { await session.endSession(); }
}
