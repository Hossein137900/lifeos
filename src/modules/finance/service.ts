import Decimal from "decimal.js";
import { Decimal128, ObjectId, type ClientSession } from "mongodb";
import { z } from "zod";
import { getDb } from "@/src/core/db/client";
import { withMutationReceipt } from "@/src/core/db/mutation";
import { parseDecimal } from "@/src/core/finance/decimal";
import { emitAutomationEvent } from "@/src/modules/automations/service";
import { getPreferences } from "@/src/design/preferences";
import { dateMinusDays, localDate } from "@/src/core/time/local-date";
import { resolveLocalDateTime } from "@/src/core/time/recurrence";

const id = z.string().regex(/^[0-9a-f]{24}$/i);
const currency = z.enum(["IRR", "IRT", "USD", "EUR"]);
const amount = z.string().trim().min(1).max(40).refine((value) => {
  try { return parseDecimal(value).isFinite() && parseDecimal(value).greaterThan(0); } catch { return false; }
}, "INVALID_AMOUNT");
const signedAmount = z.string().trim().min(1).max(40).refine((value) => {
  try { return parseDecimal(value).isFinite(); } catch { return false; }
}, "INVALID_AMOUNT");
export const accountSchema = z.object({ name: z.string().trim().min(2).max(80), currency,
  openingBalance: signedAmount.default("0"), operationId: z.uuid() });
export const transactionSchema = z.object({ kind: z.enum(["income", "expense", "transfer", "asset-purchase", "asset-sale", "loan-principal", "loan-receipt"]),
  amount, accountId: id, destinationAccountId: id.nullable().default(null),
  category: z.string().trim().min(1).max(80), occurredAt: z.iso.datetime(),
  sourceRef: z.string().trim().min(1).max(200).nullable().default(null), operationId: z.uuid() });
export const manualTransactionSchema = transactionSchema.refine((input) =>
  input.sourceRef === null && ["income", "expense", "transfer"].includes(input.kind),
"DERIVED_TRANSACTION_NOT_ALLOWED");
export const reversalSchema = z.object({ reason: z.string().trim().min(3).max(200),
  expectedVersion: z.int().positive(), operationId: z.uuid() });
export const budgetSchema = z.object({ category: z.string().trim().min(1).max(80), currency,
  periodStart: z.iso.date(), periodEnd: z.iso.date(), limit: amount, operationId: z.uuid() })
  .refine((input) => input.periodEnd >= input.periodStart, "INVALID_PERIOD");
export const periodReportQuerySchema = z.object({ accountId: id, start: z.iso.date(), end: z.iso.date() })
  .refine((input) => input.end >= input.start &&
    (Date.parse(`${input.end}T00:00:00.000Z`) - Date.parse(`${input.start}T00:00:00.000Z`)) / 86400000 <= 366,
  "INVALID_PERIOD");

export type Account = { _id: ObjectId; ownerId: string; name: string; currency: z.infer<typeof currency>;
  openingBalance: Decimal128; createdAt: Date; updatedAt: Date; version: number; schemaVersion: number; deletedAt?: Date };
export type Transaction = { _id: ObjectId; ownerId: string; kind: z.infer<typeof transactionSchema>["kind"] | "reversal";
  amount: Decimal128; currency: Account["currency"]; accountId: ObjectId; destinationAccountId: ObjectId | null;
  category: string; occurredAt: Date; sourceRef: string | null; reversalRef: ObjectId | null;
  principalAmount?: Decimal128; consumerExpenseAmount?: Decimal128; consumerIncomeAmount?: Decimal128;
  reversedAt?: Date; reversalReason?: string;
  createdAt: Date; updatedAt: Date; version: number; schemaVersion: number };
type Budget = { _id: ObjectId; ownerId: string; category: string; currency: Account["currency"];
  periodStart: string; periodEnd: string; limit: Decimal128; createdAt: Date; updatedAt: Date;
  version: number; schemaVersion: number; deletedAt?: Date };
export const accountCollection = () => getDb().collection<Account>("financialAccounts");
export const transactionCollection = () => getDb().collection<Transaction>("financialTransactions");
export const budgetCollection = () => getDb().collection<Budget>("budgets");
export const accountDto = (item: Account) => ({ id: item._id.toHexString(), name: item.name,
  currency: item.currency, openingBalance: item.openingBalance.toString(), version: item.version });
export const transactionDto = (item: Transaction) => ({ id: item._id.toHexString(), kind: item.kind,
  amount: item.amount.toString(), currency: item.currency, accountId: item.accountId.toHexString(),
  destinationAccountId: item.destinationAccountId?.toHexString() ?? null, category: item.category,
  occurredAt: item.occurredAt.toISOString(), sourceRef: item.sourceRef,
  principalAmount: item.principalAmount?.toString() ?? null,
  consumerExpenseAmount: item.consumerExpenseAmount?.toString() ?? null,
  consumerIncomeAmount: item.consumerIncomeAmount?.toString() ?? null,
  reversalRef: item.reversalRef?.toHexString() ?? null, reversedAt: item.reversedAt?.toISOString() ?? null,
  reversalReason: item.reversalReason ?? null, version: item.version });

function exact(value: string, moneyCurrency: Account["currency"]) {
  const parsed = parseDecimal(value);
  const digits = moneyCurrency === "USD" || moneyCurrency === "EUR" ? 2 : 0;
  if (parsed.decimalPlaces() > digits) throw new Error("CURRENCY_PRECISION");
  return Decimal128.fromString(parsed.toFixed(digits));
}
export async function accountOwned(ownerId: string, idString: string, session?: ClientSession) {
  if (!ObjectId.isValid(idString)) return null;
  return accountCollection().findOne({ _id: new ObjectId(idString), ownerId, deletedAt: { $exists: false } }, { session });
}
export async function createAccount(ownerId: string, raw: unknown) {
  const input = accountSchema.parse(raw);
  return withMutationReceipt(ownerId, input.operationId, "finance.account.create", async (session) => {
    const now = new Date();
    const item: Account = { _id: new ObjectId(), ownerId, name: input.name, currency: input.currency,
      openingBalance: exact(input.openingBalance, input.currency), createdAt: now, updatedAt: now,
      version: 1, schemaVersion: 1 };
    await accountCollection().insertOne(item, { session });
    return accountDto(item);
  });
}
export type CashComponents = { principal: string; consumerExpense: string; consumerIncome: string };
export async function addTransactionInSession(ownerId: string,
  input: z.output<typeof transactionSchema>, session: ClientSession, components?: CashComponents) {
  const source = await accountOwned(ownerId, input.accountId, session);
  if (!source) throw new Error("ACCOUNT_NOT_FOUND");
  let destination: Account | null = null;
  if (input.kind === "transfer") {
    if (!input.destinationAccountId || input.accountId === input.destinationAccountId) throw new Error("INVALID_TRANSFER");
    destination = await accountOwned(ownerId, input.destinationAccountId, session);
    if (!destination || destination.currency !== source.currency) throw new Error("CURRENCY_MISMATCH");
  } else if (input.destinationAccountId) throw new Error("INVALID_DESTINATION");
  const amounts = components && { principal: exact(components.principal, source.currency),
    consumerExpense: exact(components.consumerExpense, source.currency),
    consumerIncome: exact(components.consumerIncome, source.currency) };
  if (amounts) {
    const principal = new Decimal(amounts.principal.toString());
    const expense = new Decimal(amounts.consumerExpense.toString());
    const income = new Decimal(amounts.consumerIncome.toString());
    if ([principal, expense, income].some((value) => value.isNegative())) throw new Error("INVALID_COMPONENTS");
    if (input.kind === "expense" && (!principal.isZero() || !income.isZero()) ||
      input.kind === "loan-principal" && !income.isZero()) throw new Error("INVALID_COMPONENTS");
    const expected = input.kind === "expense" ? expense : input.kind === "loan-principal"
      ? principal.plus(expense) : input.kind === "loan-receipt" ? principal.plus(income).minus(expense) : null;
    if (!expected || !expected.equals(exact(input.amount, source.currency).toString()))
      throw new Error("INVALID_COMPONENTS");
  }
  const now = new Date();
  const item: Transaction = { _id: new ObjectId(), ownerId, kind: input.kind,
    amount: exact(input.amount, source.currency), currency: source.currency, accountId: source._id,
    destinationAccountId: destination?._id ?? null, category: input.category,
    occurredAt: new Date(input.occurredAt), sourceRef: input.sourceRef, reversalRef: null,
    ...(amounts ? { principalAmount: amounts.principal, consumerExpenseAmount: amounts.consumerExpense,
      consumerIncomeAmount: amounts.consumerIncome } : {}),
    createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 };
  await transactionCollection().insertOne(item, { session });
  if (item.kind === "expense" || item.consumerExpenseAmount &&
    new Decimal(item.consumerExpenseAmount.toString()).greaterThan(0)) {
    const { timezone } = await getPreferences(ownerId);
    const date = localDate(item.occurredAt, timezone);
    const budgets = await budgetCollection().find({ ownerId, category: item.category,
      currency: item.currency, periodStart: { $lte: date }, periodEnd: { $gte: date },
      deletedAt: { $exists: false } }, { session }).toArray();
    for (const budget of budgets) {
      let spent = new Decimal(0);
      const from = resolveLocalDateTime(budget.periodStart, "00:00", timezone).instant;
      const until = resolveLocalDateTime(dateMinusDays(budget.periodEnd, -1), "00:00", timezone).instant;
      const cursor = transactionCollection().find({ ownerId, kind: { $in: ["expense", "loan-principal", "loan-receipt"] },
        category: budget.category,
        currency: budget.currency, reversedAt: { $exists: false },
        occurredAt: { $gte: from, $lt: until } }, { session });
      for await (const transaction of cursor) spent = spent.plus(transaction.consumerExpenseAmount?.toString()
        ?? (transaction.kind === "expense" ? transaction.amount.toString() : "0"));
      if (spent.greaterThan(budget.limit.toString()))
        await emitAutomationEvent(ownerId, "finance.budget.exceeded", `transaction:${item._id.toHexString()}`,
          item.version, item._id, { amount: spent.toString() }, new Date(), session);
    }
  }
  return transactionDto(item);
}
export async function createTransaction(ownerId: string, raw: unknown) {
  const input = manualTransactionSchema.parse(raw);
  return withMutationReceipt(ownerId, input.operationId, "finance.transaction.create", async (session) => {
    return addTransactionInSession(ownerId, input, session);
  });
}
export async function reverseTransaction(ownerId: string, transactionId: string, raw: unknown) {
  const input = reversalSchema.parse(raw);
  if (!ObjectId.isValid(transactionId)) throw new Error("TRANSACTION_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "finance.transaction.reverse", async (session) => {
    const original = await transactionCollection().findOne({ _id: new ObjectId(transactionId), ownerId,
      version: input.expectedVersion, reversedAt: { $exists: false } }, { session });
    if (!original) throw new Error("TRANSACTION_NOT_FOUND_OR_CONFLICT");
    if (original.sourceRef || !["income", "expense", "transfer"].includes(original.kind))
      throw new Error("CORRECT_AT_SOURCE");
    return transactionDto(await writeReversalInSession(ownerId, original, input.reason, session));
  });
}
async function writeReversalInSession(ownerId: string, original: Transaction, reason: string, session: ClientSession) {
  const now = new Date();
  const result = await transactionCollection().updateOne({ _id: original._id, ownerId,
    version: original.version, reversedAt: { $exists: false } },
  { $set: { reversedAt: now, reversalReason: reason, updatedAt: now }, $inc: { version: 1 } }, { session });
  if (!result.modifiedCount) throw new Error("TRANSACTION_NOT_FOUND_OR_CONFLICT");
  const reversal: Transaction = { _id: new ObjectId(), ownerId, kind: "reversal", amount: original.amount,
    currency: original.currency, accountId: original.accountId, destinationAccountId: original.destinationAccountId,
    category: original.category, occurredAt: now, sourceRef: `reversal:${original._id.toHexString()}`,
    reversalRef: original._id, reversalReason: reason, createdAt: now, updatedAt: now,
    version: 1, schemaVersion: 1 };
  await transactionCollection().insertOne(reversal, { session });
  return reversal;
}
/** Called only by the owning source module inside its mutation transaction. */
export async function reverseSourceTransactionInSession(ownerId: string, transactionId: ObjectId,
  kind: z.infer<typeof transactionSchema>["kind"], sourceRef: string, reason: string, session: ClientSession) {
  const original = await transactionCollection().findOne({ _id: transactionId, ownerId,
    kind, sourceRef, reversedAt: { $exists: false } }, { session });
  if (!original) throw new Error("SOURCE_TRANSACTION_NOT_FOUND_OR_CONFLICT");
  await writeReversalInSession(ownerId, original, reason, session);
  return original;
}
export async function reverseSourceExpenseInSession(ownerId: string, transactionId: ObjectId,
  sourceRef: string, reason: string, session: ClientSession) {
  return reverseSourceTransactionInSession(ownerId, transactionId, "expense", sourceRef, reason, session);
}
export async function accountBalance(ownerId: string, account: Account) {
  let balance = new Decimal(account.openingBalance.toString());
  const cursor = transactionCollection().find({ ownerId,
    kind: { $ne: "reversal" }, reversedAt: { $exists: false },
    $or: [{ accountId: account._id }, { destinationAccountId: account._id }] });
  for await (const item of cursor) {
    const value = new Decimal(item.amount.toString());
    if (item.kind === "income" || item.kind === "asset-sale" || item.kind === "loan-receipt") balance = balance.plus(value);
    else if (item.kind === "transfer") balance = item.accountId.equals(account._id)
      ? balance.minus(value) : balance.plus(value);
    else balance = balance.minus(value);
  }
  return balance.toFixed(account.currency === "USD" || account.currency === "EUR" ? 2 : 0);
}
export async function financeOverview(ownerId: string) {
  const accounts = await accountCollection().find({ ownerId, deletedAt: { $exists: false } }).sort({ createdAt: 1 }).toArray();
  const balances = await Promise.all(accounts.map(async (item) => ({ ...accountDto(item), balance: await accountBalance(ownerId, item) })));
  const transactions = await transactionCollection().find({ ownerId }).sort({ occurredAt: -1, _id: -1 }).limit(50).toArray();
  const purchaseItems = transactions.length ? await getDb().collection<{ ownerId: string;
    transactionId: ObjectId; receiptFileId?: ObjectId | null }>("shoppingItems").find({ ownerId,
      transactionId: { $in: transactions.map((item) => item._id) },
      receiptFileId: { $type: "objectId" } }).toArray() : [];
  const tradeIds = [...new Set(transactions.flatMap((item) => {
    const match = /^trade:([a-f0-9]{24})(?::v\d+)?(?::s[a-f0-9]{24})?$/i.exec(item.sourceRef ?? "");
    return match ? [match[1]] : [];
  }))].map((value) => new ObjectId(value));
  const tradeItems = tradeIds.length ? await getDb().collection<{ ownerId: string;
    _id: ObjectId; receiptFileId?: ObjectId | null }>("trades").find({ ownerId,
      _id: { $in: tradeIds }, receiptFileId: { $type: "objectId" } }).toArray() : [];
  const paymentItems = transactions.length ? await getDb().collection<{ ownerId: string;
    transactionId: ObjectId; receiptFileId?: ObjectId | null }>("payments").find({ ownerId,
      transactionId: { $in: transactions.map((item) => item._id) },
      receiptFileId: { $type: "objectId" } }).toArray() : [];
  const receipts = new Map([...purchaseItems, ...paymentItems].map((item) =>
    [item.transactionId.toHexString(), item.receiptFileId!.toHexString()]));
  const tradeReceipts = new Map(tradeItems.map((item) => [item._id.toHexString(),
    item.receiptFileId!.toHexString()]));
  return { accounts: balances, transactions: transactions.map((item) => ({ ...transactionDto(item),
    receiptFileId: receipts.get(item._id.toHexString()) ??
      (!item.reversedAt ? tradeReceipts.get(/^trade:([a-f0-9]{24})/i.exec(item.sourceRef ?? "")?.[1] ?? "")
        : null) ?? null })) };
}
export async function saveBudget(ownerId: string, raw: unknown) {
  const input = budgetSchema.parse(raw);
  return withMutationReceipt(ownerId, input.operationId, "finance.budget.save", async (session) => {
    const now = new Date();
    const item = await budgetCollection().findOneAndUpdate({ ownerId, category: input.category,
      currency: input.currency, periodStart: input.periodStart, periodEnd: input.periodEnd,
      deletedAt: { $exists: false } }, { $set: { limit: exact(input.limit, input.currency), updatedAt: now },
      $setOnInsert: { _id: new ObjectId(), ownerId, category: input.category, currency: input.currency,
        periodStart: input.periodStart, periodEnd: input.periodEnd, createdAt: now, schemaVersion: 1 },
      $inc: { version: 1 } }, { upsert: true, session, returnDocument: "after" });
    if (!item) throw new Error("BUDGET_SAVE_FAILED");
    return { id: item._id.toHexString(), category: item.category, currency: item.currency,
      periodStart: item.periodStart, periodEnd: item.periodEnd, limit: item.limit.toString(), version: item.version };
  });
}
export async function budgetReport(ownerId: string, start: string, end: string) {
  const { timezone } = await getPreferences(ownerId);
  const budgets = await budgetCollection().find({ ownerId, deletedAt: { $exists: false }, periodEnd: { $gte: start },
    periodStart: { $lte: end } }).toArray();
  const result = [];
  for (const budget of budgets) {
    let spent = new Decimal(0);
    const from = resolveLocalDateTime(budget.periodStart, "00:00", timezone).instant;
    const until = resolveLocalDateTime(dateMinusDays(budget.periodEnd, -1), "00:00", timezone).instant;
    const cursor = transactionCollection().find({ ownerId,
      kind: { $in: ["expense", "loan-principal", "loan-receipt"] }, currency: budget.currency,
      category: budget.category, reversedAt: { $exists: false }, occurredAt: { $gte: from, $lt: until } });
    for await (const tx of cursor) spent = spent.plus(tx.consumerExpenseAmount?.toString()
      ?? (tx.kind === "expense" ? tx.amount.toString() : "0"));
    result.push({ id: budget._id.toHexString(), category: budget.category, currency: budget.currency,
      limit: budget.limit.toString(), spent: spent.toString(), periodStart: budget.periodStart,
      periodEnd: budget.periodEnd });
  }
  return result;
}

/** A restated cash report for one owned account and its native currency. */
export async function periodReport(ownerId: string, raw: unknown) {
  const input = periodReportQuerySchema.parse(raw);
  const account = await accountOwned(ownerId, input.accountId);
  if (!account) throw new Error("ACCOUNT_NOT_FOUND");
  const { timezone } = await getPreferences(ownerId);
  const from = resolveLocalDateTime(input.start, "00:00", timezone).instant;
  const until = resolveLocalDateTime(dateMinusDays(input.end, -1), "00:00", timezone).instant;
  const digits = account.currency === "USD" || account.currency === "EUR" ? 2 : 0;
  const money = (value: Decimal) => value.toFixed(digits);
  const totals = { income: new Decimal(0), expense: new Decimal(0), transferIn: new Decimal(0),
    transferOut: new Decimal(0), assetPurchases: new Decimal(0), assetSales: new Decimal(0),
    loanPrincipal: new Decimal(0), loanReceipts: new Decimal(0) };
  const categories = new Map<string, Decimal>();
  const days = new Map<string, { income: Decimal; expense: Decimal; net: Decimal }>();
  let opening = new Decimal(account.openingBalance.toString());
  let net = new Decimal(0);
  const cursor = transactionCollection().find({ ownerId, kind: { $ne: "reversal" },
    reversedAt: { $exists: false }, occurredAt: { $lt: until },
    $or: [{ accountId: account._id }, { destinationAccountId: account._id }] });
  for await (const transaction of cursor) {
    const value = new Decimal(transaction.amount.toString());
    const incoming = transaction.kind === "income" || transaction.kind === "asset-sale" ||
      transaction.kind === "loan-receipt" || transaction.kind === "transfer" &&
      transaction.destinationAccountId?.equals(account._id);
    const delta = incoming ? value : value.negated();
    if (transaction.occurredAt < from) { opening = opening.plus(delta); continue; }
    net = net.plus(delta);
    const day = localDate(transaction.occurredAt, timezone);
    const daily = days.get(day) ?? { income: new Decimal(0), expense: new Decimal(0), net: new Decimal(0) };
    daily.net = daily.net.plus(delta);
    const consumerIncome = new Decimal(transaction.consumerIncomeAmount?.toString()
      ?? (transaction.kind === "income" ? value.toString() : "0"));
    const consumerExpense = new Decimal(transaction.consumerExpenseAmount?.toString()
      ?? (transaction.kind === "expense" ? value.toString() : "0"));
    if (consumerIncome.greaterThan(0)) {
      totals.income = totals.income.plus(consumerIncome);
      daily.income = daily.income.plus(consumerIncome);
    }
    if (consumerExpense.greaterThan(0)) {
      totals.expense = totals.expense.plus(consumerExpense);
      daily.expense = daily.expense.plus(consumerExpense);
      categories.set(transaction.category,
        (categories.get(transaction.category) ?? new Decimal(0)).plus(consumerExpense));
    }
    if (transaction.kind === "transfer") {
      if (incoming) totals.transferIn = totals.transferIn.plus(value);
      else totals.transferOut = totals.transferOut.plus(value);
    } else if (transaction.kind === "asset-purchase") totals.assetPurchases = totals.assetPurchases.plus(value);
    else if (transaction.kind === "asset-sale") totals.assetSales = totals.assetSales.plus(value);
    else if (transaction.kind === "loan-principal") totals.loanPrincipal = totals.loanPrincipal.plus(
      transaction.principalAmount?.toString() ?? value.toString());
    else if (transaction.kind === "loan-receipt") totals.loanReceipts = totals.loanReceipts.plus(
      transaction.principalAmount?.toString() ?? value.toString());
    days.set(day, daily);
  }
  return { accountId: account._id.toHexString(), accountName: account.name, currency: account.currency,
    timezone, start: input.start, end: input.end, fromInclusive: from.toISOString(),
    untilExclusive: until.toISOString(), openingBalance: money(opening), closingBalance: money(opening.plus(net)),
    netChange: money(net), totals: Object.fromEntries(Object.entries(totals).map(([key, value]) =>
      [key, money(value)])),
    categories: [...categories].sort((a, b) => b[1].comparedTo(a[1])).map(([name, value]) =>
      ({ name, amount: money(value) })),
    days: [...days].sort((a, b) => a[0].localeCompare(b[0])).map(([date, value]) =>
      ({ date, income: money(value.income), expense: money(value.expense), net: money(value.net) })) };
}
