import { Decimal128, ObjectId, type ClientSession } from "mongodb";
import { z } from "zod";
import { getDb, getMongoClient } from "@/src/core/db/client";
import { withMutationReceipt } from "@/src/core/db/mutation";
import { normalizeSearch } from "@/src/core/search/normalize";
import { taskCollection, type TaskDocument } from "@/src/modules/goals/repository";
import { notificationCollection, reminderCollection, type ReminderDocument } from "@/src/modules/notifications/service";
import { getPreferences, type Preferences } from "@/src/design/preferences";
import { parseDecimal } from "@/src/core/finance/decimal";

const id = z.string().regex(/^[0-9a-f]{24}$/i);
export const triggers = ["task.done", "reading.finished", "finance.budget.exceeded", "market.alert", "trade.due"] as const;
export const actionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("notify"), title: z.string().trim().min(2).max(120) }),
  z.object({ kind: z.literal("create-task"), title: z.string().trim().min(2).max(120) }),
  z.object({ kind: z.literal("create-reminder"), title: z.string().trim().min(2).max(120),
    dueMinutes: z.int().min(1).max(10080) }),
  z.object({ kind: z.literal("sync-progress") }),
  z.object({ kind: z.literal("set-mode"), modeId: z.string().trim().min(1).max(64) }),
]);
export const ruleSchema = z.object({ name: z.string().trim().min(2).max(100),
  trigger: z.enum(triggers), condition: z.object({ minAmount: z.string().trim().max(40).nullable().refine((value) => {
    if (value === null) return true;
    try { return parseDecimal(value).isFinite() && parseDecimal(value).greaterThanOrEqualTo(0); }
    catch { return false; }
  }) }).default({ minAmount: null }),
  action: actionSchema, cooldownSeconds: z.int().min(0).max(86400).default(0),
  operationId: z.uuid() });
export const ruleActionSchema = z.object({ enabled: z.boolean(), expectedVersion: z.int().positive(),
  operationId: z.uuid() });
type Trigger = (typeof triggers)[number];
type Action = z.infer<typeof actionSchema>;
type Rule = { _id: ObjectId; ownerId: string; name: string; trigger: Trigger;
  condition: { minAmount: string | null }; action: Action; enabled: boolean;
  cooldownSeconds: number; lastRunAt: Date | null; ruleVersion: number;
  createdAt: Date; updatedAt: Date; version: number; schemaVersion: number; deletedAt?: Date };
type Event = { _id: ObjectId; ownerId: string; eventId: string; trigger: Trigger; sourceRef: string;
  sourceVersion: number; sourceId: ObjectId | null; payload: { amount?: string };
  dueAt: Date; status: "queued" | "leased" | "retry" | "done" | "dead";
  leaseUntil: Date | null; attempts: number; depth: number; lastErrorCode: string | null;
  createdAt: Date; updatedAt: Date; version: number; schemaVersion: number };
type Run = { _id: ObjectId; ownerId: string; eventId: string; ruleId: ObjectId; ruleVersion: number;
  status: "done" | "skipped"; message: string; createdAt: Date; updatedAt: Date;
  version: number; schemaVersion: number };
type RateBucket = { _id: ObjectId; ownerId: string; hour: Date; used: number; expiresAt: Date;
  createdAt: Date; updatedAt: Date; schemaVersion: number };
const MAX_ACTIONS_PER_OWNER_HOUR = 60;
const rules = () => getDb().collection<Rule>("automationRules");
const events = () => getDb().collection<Event>("automationEvents");
const runs = () => getDb().collection<Run>("automationRuns");
const rateBuckets = () => getDb().collection<RateBucket>("automationRateBuckets");
const ruleDto = (item: Rule) => ({ id: item._id.toHexString(), name: item.name, trigger: item.trigger,
  condition: item.condition, action: item.action, enabled: item.enabled,
  cooldownSeconds: item.cooldownSeconds, ruleVersion: item.ruleVersion, version: item.version });
export const templates = [
  { id: "trade-reminder", nameFa: "معاملهٔ موعددار → یادآوری", nameEn: "Due trade → reminder",
    trigger: "trade.due", action: { kind: "create-reminder", title: "Trade settlement", dueMinutes: 1 } },
  { id: "task-goal", nameFa: "کار کامل → پیشرفت هدف", nameEn: "Task done → goal progress",
    trigger: "task.done", action: { kind: "sync-progress" } },
  { id: "reading-goal", nameFa: "مطالعه → پیشرفت کتاب و هدف", nameEn: "Reading → book and goal progress",
    trigger: "reading.finished", action: { kind: "sync-progress" } },
  { id: "budget-alert", nameFa: "عبور بودجه → هشدار", nameEn: "Budget exceeded → alert",
    trigger: "finance.budget.exceeded", action: { kind: "notify", title: "Budget exceeded" } },
  { id: "price-alert", nameFa: "قیمت معتبر → اعلان", nameEn: "Valid price crossing → notification",
    trigger: "market.alert", action: { kind: "notify", title: "Price threshold crossed" } },
] as const;
export async function automationOverview(ownerId: string) {
  const [allRules, recentRuns, dead] = await Promise.all([
    rules().find({ ownerId, deletedAt: { $exists: false } }).sort({ createdAt: -1 }).limit(50).toArray(),
    runs().find({ ownerId }).sort({ createdAt: -1 }).limit(50).toArray(),
    events().find({ ownerId, status: "dead" }).sort({ createdAt: -1 }).limit(20).toArray(),
  ]);
  return { rules: allRules.map(ruleDto), runs: recentRuns.map((item) => ({ id: item._id.toHexString(),
    eventId: item.eventId, ruleId: item.ruleId.toHexString(), status: item.status,
    message: item.message, createdAt: item.createdAt.toISOString() })),
    dead: dead.map((item) => ({ id: item._id.toHexString(), trigger: item.trigger,
      error: item.lastErrorCode, attempts: item.attempts, version: item.version })) };
}
export async function previewRule(ownerId: string, raw: unknown) {
  const input = ruleSchema.parse(raw);
  const prefs = await getPreferences(ownerId);
  return { trigger: input.trigger, action: input.action, condition: input.condition,
    eligible: prefs.enabledModules.includes("F05"),
    message: prefs.enabledModules.includes("F05") ? "READY" : "ENABLE_AUTOMATION_MODULE" };
}
export async function createRule(ownerId: string, raw: unknown) {
  const input = ruleSchema.parse(raw);
  const condition = { minAmount: input.condition.minAmount === null ? null : parseDecimal(input.condition.minAmount).toString() };
  return withMutationReceipt(ownerId, input.operationId, "automation.rule.create", async (session) => {
    const now = new Date();
    const item: Rule = { _id: new ObjectId(), ownerId, name: input.name, trigger: input.trigger,
      condition, action: input.action, enabled: true,
      cooldownSeconds: input.cooldownSeconds, lastRunAt: null, ruleVersion: 1,
      createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 };
    await rules().insertOne(item, { session });
    return ruleDto(item);
  });
}
export async function changeRule(ownerId: string, idString: string, raw: unknown) {
  const input = ruleActionSchema.parse(raw);
  if (!ObjectId.isValid(idString)) throw new Error("RULE_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "automation.rule.change", async (session) => {
    const item = await rules().findOneAndUpdate({ _id: new ObjectId(idString), ownerId,
      version: input.expectedVersion, deletedAt: { $exists: false } },
      { $set: { enabled: input.enabled, updatedAt: new Date() }, $inc: { version: 1, ruleVersion: 1 } },
      { session, returnDocument: "after" });
    if (!item) throw new Error("RULE_NOT_FOUND_OR_CONFLICT");
    return ruleDto(item);
  });
}
export async function emitAutomationEvent(ownerId: string, trigger: Trigger, sourceRef: string,
  sourceVersion: number, sourceId: ObjectId | null, payload: Event["payload"] = {},
  dueAt = new Date(), session?: ClientSession) {
  if (!sourceRef || sourceVersion < 1) throw new Error("INVALID_EVENT_SOURCE");
  const now = new Date();
  await events().updateOne({ ownerId, trigger, sourceRef, sourceVersion },
    { $setOnInsert: { _id: new ObjectId(), ownerId, eventId: crypto.randomUUID(),
      trigger, sourceRef, sourceVersion, sourceId, payload, dueAt, status: "queued",
      leaseUntil: null, attempts: 0, depth: 0, lastErrorCode: null,
      createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 } }, { upsert: true, session });
}
function conditionMatches(rule: Rule, event: Event) {
  if (rule.condition.minAmount === null) return true;
  try { return parseDecimal(event.payload.amount ?? "0").greaterThanOrEqualTo(parseDecimal(rule.condition.minAmount)); }
  catch { return false; }
}
async function reserveActionQuota(ownerId: string, now: Date, session: ClientSession) {
  const hour = new Date(now);
  hour.setUTCMinutes(0, 0, 0);
  const current = await rateBuckets().findOne({ ownerId, hour }, { session });
  if (current && current.used >= MAX_ACTIONS_PER_OWNER_HOUR) return false;
  if (current) {
    const updated = await rateBuckets().updateOne({ _id: current._id, ownerId, used: current.used },
      { $inc: { used: 1 }, $set: { updatedAt: now } }, { session });
    if (!updated.modifiedCount) throw new Error("AUTOMATION_RATE_CONFLICT");
  } else {
    await rateBuckets().insertOne({ _id: new ObjectId(), ownerId, hour, used: 1,
      expiresAt: new Date(hour.getTime() + 48 * 3600000), createdAt: now, updatedAt: now, schemaVersion: 1 },
    { session });
  }
  return true;
}
async function sourceStillValid(event: Event, session: ClientSession, now: Date) {
  if (event.trigger === "market.alert") {
    const alertId = /^priceAlert:([0-9a-f]{24})$/i.exec(event.sourceRef)?.[1];
    if (!alertId || event.sourceId || now.getTime() - event.sourceVersion > 15 * 60000 ||
      event.sourceVersion > now.getTime() + 60000) return false;
    return !!await getDb().collection("priceAlerts").findOne({ _id: new ObjectId(alertId),
      ownerId: event.ownerId, active: true }, { session });
  }
  if (!event.sourceId) return false;
  const collection = event.trigger === "task.done" ? "tasks" : event.trigger === "reading.finished" ? "books"
    : event.trigger === "finance.budget.exceeded" ? "financialTransactions" : "trades";
  const item = await getDb().collection<{ status?: string; version: number; deletedAt?: Date;
    settlementMode?: "immediate" | "manual"; settlementAt?: Date | null }>(collection)
    .findOne({ _id: event.sourceId, ownerId: event.ownerId, deletedAt: { $exists: false } }, { session });
  return !!item && item.version === event.sourceVersion &&
    (event.trigger !== "task.done" || item.status === "done") &&
    (event.trigger !== "trade.due" || item.settlementMode === "manual" && !item.settlementAt);
}
async function runAction(rule: Rule, event: Event, session: ClientSession) {
  const now = new Date();
  const ref = `automation:${event.eventId}:${rule._id.toHexString()}`;
  if (rule.action.kind === "notify") {
    await notificationCollection().updateOne({ ownerId: event.ownerId, eventId: ref },
      { $setOnInsert: { _id: new ObjectId(), ownerId: event.ownerId, eventId: ref,
        kind: "automation", title: rule.action.title, message: rule.name, readAt: null,
        createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 } }, { upsert: true, session });
  } else if (rule.action.kind === "create-reminder") {
    const reminder: ReminderDocument = { _id: new ObjectId(), ownerId: event.ownerId,
      title: rule.action.title, message: rule.name,
      dueAt: new Date(now.getTime() + rule.action.dueMinutes * 60000),
      sourceType: null, sourceId: null, sourceRef: ref, status: "queued", leaseUntil: null,
      attempts: 0, maxAttempts: 5, lastErrorCode: null,
      createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 };
    await reminderCollection().updateOne({ ownerId: event.ownerId, sourceRef: ref },
      { $setOnInsert: reminder }, { upsert: true, session });
  } else if (rule.action.kind === "create-task") {
    const title = rule.action.title;
    const task: TaskDocument & { automationSourceRef: string } = { _id: new ObjectId(), ownerId: event.ownerId,
      goalId: null, projectId: null, parentId: null, recurrenceId: null,
      title, titleNormalized: normalizeSearch(title), status: "open", priority: "normal",
      dueAt: null, dueDate: null, checklist: [], automationSourceRef: ref,
      createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 };
    await taskCollection(getDb()).updateOne({ ownerId: event.ownerId, automationSourceRef: ref },
      { $setOnInsert: task }, { upsert: true, session });
  } else if (rule.action.kind === "sync-progress") {
    if (event.trigger !== "task.done" && event.trigger !== "reading.finished") return;
    const source = event.trigger === "task.done" ? await taskCollection(getDb()).findOne({ _id: event.sourceId!,
      ownerId: event.ownerId }, { session }) : await getDb().collection<{ goalId: ObjectId | null; readPage: number }>("books")
      .findOne({ _id: event.sourceId!, ownerId: event.ownerId }, { session });
    if (!source?.goalId) return;
    const amount = event.trigger === "task.done" ? "1" : String((source as { readPage: number }).readPage);
    await getDb().collection("goalProgress").updateOne({ ownerId: event.ownerId,
      sourceRef: `${event.trigger === "task.done" ? "task" : "book"}:${event.sourceId!.toHexString()}` },
    { $set: { goalId: source.goalId, delta: Decimal128.fromString(amount), occurredAt: now, updatedAt: now },
      $setOnInsert: { _id: new ObjectId(), ownerId: event.ownerId,
        sourceRef: `${event.trigger === "task.done" ? "task" : "book"}:${event.sourceId!.toHexString()}`,
        createdAt: now, schemaVersion: 1 }, $inc: { version: 1 } }, { upsert: true, session });
  } else if (rule.action.kind === "set-mode") {
    const modeId = rule.action.modeId;
    if (!["default", "work", "study", "travel", "rest"].includes(modeId) &&
      (!ObjectId.isValid(modeId) || !await getDb().collection("modes").findOne({ _id: new ObjectId(modeId),
        ownerId: event.ownerId, deletedAt: { $exists: false } }, { session }))) throw new Error("MODE_NOT_FOUND");
    await getDb().collection<Preferences>("userPreferences").updateOne({ ownerId: event.ownerId },
      { $set: { activeModeId: modeId, updatedAt: now }, $inc: { version: 1 } }, { session });
  }
}
export async function processOneAutomationEvent(now = new Date()): Promise<boolean> {
  const event = await events().findOneAndUpdate({ $or: [
    { status: { $in: ["queued", "retry"] }, dueAt: { $lte: now } },
    { status: "leased", leaseUntil: { $lte: now } },
  ] }, { $set: { status: "leased", leaseUntil: new Date(now.getTime() + 30000), updatedAt: now },
    $inc: { attempts: 1, version: 1 } }, { sort: { dueAt: 1 }, returnDocument: "after" });
  if (!event) return false;
  const session = getMongoClient().startSession();
  try {
    await session.withTransaction(async () => {
      const current = await events().findOne({ _id: event._id, status: "leased", version: event.version }, { session });
      if (!current) return;
      const userId = ObjectId.isValid(event.ownerId) ? new ObjectId(event.ownerId) : event.ownerId;
      const owner = await getDb().collection<{ _id: ObjectId | string }>("user").findOne({ _id: userId }, { session });
      const valid = owner && event.depth <= 3 && await sourceStillValid(event, session, now);
      if (!valid) {
        await events().updateOne({ _id: event._id, version: event.version },
          { $set: { status: "done", leaseUntil: null, lastErrorCode: "SOURCE_CHANGED_OR_OWNER_MISSING",
            updatedAt: now }, $inc: { version: 1 } }, { session });
        return;
      }
      const prefs = await getPreferences(event.ownerId);
      const matching = await rules().find({ ownerId: event.ownerId, trigger: event.trigger, enabled: true,
        deletedAt: { $exists: false } }, { session }).toArray();
      for (const rule of matching) {
        const key = { ownerId: event.ownerId, eventId: event.eventId, ruleId: rule._id };
        if (await runs().findOne(key, { session })) continue;
        const cooldown = rule.lastRunAt && now.getTime() - rule.lastRunAt.getTime() < rule.cooldownSeconds * 1000;
        const moduleEnabled = prefs.enabledModules.includes("F05");
        const matches = conditionMatches(rule, event);
        const eligible = moduleEnabled && matches && !cooldown;
        const rateLimited = eligible && !await reserveActionQuota(event.ownerId, now, session);
        const allowed = eligible && !rateLimited;
        if (allowed) await runAction(rule, event, session);
        await runs().insertOne({ _id: new ObjectId(), ...key, ruleVersion: rule.ruleVersion,
          status: allowed ? "done" : "skipped", message: !moduleEnabled ? "MODULE_DISABLED"
            : cooldown ? "COOLDOWN" : !matches ? "CONDITION_FALSE" : rateLimited ? "RATE_LIMITED" : "OK",
          createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 }, { session });
        if (allowed) await rules().updateOne({ _id: rule._id, ownerId: event.ownerId },
          { $set: { lastRunAt: now, updatedAt: now }, $inc: { version: 1 } }, { session });
      }
      await events().updateOne({ _id: event._id, version: event.version },
        { $set: { status: "done", leaseUntil: null, updatedAt: now }, $inc: { version: 1 } }, { session });
    });
  } catch {
    const dead = event.attempts >= 5;
    await events().updateOne({ _id: event._id, status: "leased", version: event.version },
      { $set: { status: dead ? "dead" : "retry", leaseUntil: null,
        dueAt: new Date(now.getTime() + Math.min(60000, 1000 * 2 ** event.attempts)),
        lastErrorCode: "ACTION_FAILED", updatedAt: now }, $inc: { version: 1 } });
  } finally { await session.endSession(); }
  return true;
}
export async function retryAutomationEvent(ownerId: string, idString: string, expectedVersion: number) {
  if (!id.safeParse(idString).success) throw new Error("EVENT_NOT_FOUND");
  const result = await events().updateOne({ _id: new ObjectId(idString), ownerId,
    status: "dead", version: expectedVersion }, { $set: { status: "queued", dueAt: new Date(),
      attempts: 0, lastErrorCode: null, updatedAt: new Date() }, $inc: { version: 1 } });
  if (!result.modifiedCount) throw new Error("EVENT_NOT_FOUND_OR_CONFLICT");
  return { queued: true };
}
