import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb, getMongoClient } from "@/src/core/db/client";
import { withMutationReceipt } from "@/src/core/db/mutation";
import { ownedEntity, entityRefSchema, type EntityRef } from "@/src/core/relations/service";

export type ReminderDocument = { _id: ObjectId; ownerId: string; title: string; message: string; dueAt: Date;
  sourceType: EntityRef["type"] | null; sourceId: ObjectId | null; sourceRef: string | null;
  status: "queued" | "leased" | "done" | "dead" | "cancelled"; leaseUntil: Date | null;
  attempts: number; maxAttempts: number; lastErrorCode: string | null; createdAt: Date; updatedAt: Date;
  version: number; schemaVersion: number; deletedAt?: Date };
export type NotificationDocument = { _id: ObjectId; ownerId: string; eventId: string; kind: string; title: string; message: string;
  sourceType?: EntityRef["type"] | null; sourceId?: ObjectId | null; readAt: Date | null; snoozedUntil?: Date | null;
  pushQueuedAt?: Date; createdAt: Date; updatedAt: Date; version: number; schemaVersion: number };
export type NotificationPreferences = { ownerId: string; quietStart: string | null; quietEnd: string | null;
  hideSensitive: boolean; inAppEnabled: boolean; pushEnabled: boolean;
  channels: { reminders: boolean; goals: boolean; finance: boolean; market: boolean; automation: boolean };
  updatedAt: Date; version: number };
export const defaultPushChannels = { reminders: true, goals: true, finance: true, market: true, automation: true };
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const reminderSchema = z.object({ title: z.string().trim().min(2).max(200), message: z.string().trim().max(2000).default(""),
  dueAt: z.iso.datetime(), source: entityRefSchema.nullable().default(null), operationId: z.uuid() });
export const notificationActionSchema = z.object({ action: z.enum(["read", "unread", "snooze"]),
  snoozedUntil: z.iso.datetime().optional(), expectedVersion: z.int().positive(), operationId: z.uuid() });
export const preferenceSchema = z.object({ quietStart: clock.nullable(), quietEnd: clock.nullable(),
  hideSensitive: z.boolean(), inAppEnabled: z.boolean(), pushEnabled: z.boolean(),
  channels: z.object({ reminders: z.boolean(), goals: z.boolean(), finance: z.boolean(),
    market: z.boolean(), automation: z.boolean() }).default(defaultPushChannels) });
export const reminderCollection = () => getDb().collection<ReminderDocument>("reminders");
export const notificationCollection = () => getDb().collection<NotificationDocument>("notifications");
export const notificationDto = (item: NotificationDocument, hideSensitive = false) => ({ id: item._id.toHexString(),
  title: hideSensitive ? "••••" : item.title, message: hideSensitive ? "" : item.message, kind: item.kind,
  source: item.sourceType && item.sourceId ? { type: item.sourceType, id: item.sourceId.toHexString() } : null,
  readAt: item.readAt?.toISOString() ?? null, snoozedUntil: item.snoozedUntil?.toISOString() ?? null,
  createdAt: item.createdAt.toISOString(), version: item.version });
export const reminderDto = (item: ReminderDocument) => ({ id: item._id.toHexString(), title: item.title, message: item.message,
  dueAt: item.dueAt.toISOString(), status: item.status, source: item.sourceType && item.sourceId ?
    { type: item.sourceType, id: item.sourceId.toHexString() } : null, version: item.version });

export async function notificationPreferences(ownerId: string): Promise<NotificationPreferences> {
  const found = await getDb().collection<NotificationPreferences>("notificationPreferences").findOne({ ownerId });
  return found ? { ...found, channels: found.channels ?? defaultPushChannels }
    : { ownerId, quietStart: null, quietEnd: null, hideSensitive: false, inAppEnabled: true, pushEnabled: false,
      channels: defaultPushChannels, updatedAt: new Date(), version: 1 };
}
export async function setNotificationPreferences(ownerId: string, raw: unknown) {
  const input = preferenceSchema.parse(raw);
  const now = new Date();
  await getDb().collection<NotificationPreferences>("notificationPreferences").updateOne({ ownerId },
    { $set: { ...input, updatedAt: now }, $setOnInsert: { ownerId }, $inc: { version: 1 } }, { upsert: true });
  return notificationPreferences(ownerId);
}
export async function createReminder(ownerId: string, raw: unknown) {
  const input = reminderSchema.parse(raw);
  const dueAt = new Date(input.dueAt);
  if (dueAt.getTime() < Date.now() - 60000) throw new Error("DUE_IN_PAST");
  return withMutationReceipt(ownerId, input.operationId, "reminder.create", async (session) => {
    if (input.source && !await ownedEntity(ownerId, input.source, session)) throw new Error("SOURCE_NOT_FOUND");
    const now = new Date();
    const item: ReminderDocument = { _id: new ObjectId(), ownerId, title: input.title, message: input.message,
      dueAt, sourceType: input.source?.type ?? null, sourceId: input.source ? new ObjectId(input.source.id) : null,
      sourceRef: null, status: "queued", leaseUntil: null, attempts: 0, maxAttempts: 5, lastErrorCode: null,
      createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 };
    await reminderCollection().insertOne(item, { session });
    return reminderDto(item);
  });
}
export async function cancelReminder(ownerId: string, id: string, expectedVersion: number, operationId: string) {
  if (!ObjectId.isValid(id)) throw new Error("REMINDER_NOT_FOUND");
  return withMutationReceipt(ownerId, operationId, "reminder.cancel", async (session) => {
    const result = await reminderCollection().findOneAndUpdate({ _id: new ObjectId(id), ownerId, version: expectedVersion,
      status: { $in: ["queued", "done"] } }, { $set: { status: "cancelled", updatedAt: new Date() }, $inc: { version: 1 } },
    { session, returnDocument: "after" });
    if (!result) throw new Error("REMINDER_NOT_FOUND_OR_CONFLICT");
    return reminderDto(result);
  });
}
export async function notificationAction(ownerId: string, id: string, raw: unknown) {
  const input = notificationActionSchema.parse(raw);
  if (!ObjectId.isValid(id)) throw new Error("NOTIFICATION_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, `notification.${input.action}`, async (session) => {
    const previous = await notificationCollection().findOne({ _id: new ObjectId(id), ownerId,
      version: input.expectedVersion }, { session });
    if (!previous) throw new Error("NOTIFICATION_NOT_FOUND_OR_CONFLICT");
    const now = new Date();
    if (input.action === "snooze") {
      if (!input.snoozedUntil || new Date(input.snoozedUntil) <= now || !previous.eventId.startsWith("reminder:")) throw new Error("INVALID_SNOOZE");
      const reminderId = previous.eventId.slice("reminder:".length);
      const reminder = await reminderCollection().findOneAndUpdate({ _id: new ObjectId(reminderId), ownerId, status: "done" },
        { $set: { status: "queued", dueAt: new Date(input.snoozedUntil), updatedAt: now, leaseUntil: null },
          $inc: { version: 1 } }, { session, returnDocument: "after" });
      if (!reminder) throw new Error("REMINDER_NOT_FOUND");
    }
    const changes: Partial<NotificationDocument> = { updatedAt: now };
    if (input.action === "read") changes.readAt = now;
    if (input.action === "unread") changes.readAt = null;
    if (input.action === "snooze") changes.snoozedUntil = new Date(input.snoozedUntil!);
    const updated = await notificationCollection().findOneAndUpdate({ _id: previous._id, ownerId, version: previous.version },
      { $set: changes, $inc: { version: 1 } }, { session, returnDocument: "after" });
    if (!updated) throw new Error("NOTIFICATION_NOT_FOUND_OR_CONFLICT");
    return notificationDto(updated);
  });
}

export async function processOneReminder(now = new Date()): Promise<boolean> {
  const reminders = reminderCollection();
  const item = await reminders.findOneAndUpdate({ $or: [
    { status: "queued", dueAt: { $lte: now } }, { status: "leased", leaseUntil: { $lte: now } }] },
  { $set: { status: "leased", leaseUntil: new Date(now.getTime() + 30000), updatedAt: now }, $inc: { attempts: 1, version: 1 } },
  { sort: { dueAt: 1 }, returnDocument: "after" });
  if (!item) return false;
  const session = getMongoClient().startSession();
  try {
    await session.withTransaction(async () => {
      const current = await reminders.findOne({ _id: item._id, status: "leased" }, { session });
      if (!current) return;
      const user = await getDb().collection<{ _id: ObjectId | string; deletedAt?: Date }>("user")
        .findOne({ _id: { $in: ObjectId.isValid(item.ownerId) ? [item.ownerId, new ObjectId(item.ownerId)] : [item.ownerId] },
          deletedAt: { $exists: false } }, { session });
      const source = item.sourceType && item.sourceId ? await ownedEntity(item.ownerId,
        { type: item.sourceType, id: item.sourceId.toHexString() }, session) : true;
      if (!user || !source) { await reminders.updateOne({ _id: item._id },
        { $set: { status: "dead", lastErrorCode: "OWNER_OR_SOURCE_MISSING", leaseUntil: null, updatedAt: now }, $inc: { version: 1 } }, { session }); return; }
      const eventId = `reminder:${item._id.toHexString()}`;
      await notificationCollection().updateOne({ ownerId: item.ownerId, eventId },
        { $set: { title: item.title, message: item.message, readAt: null, snoozedUntil: null, updatedAt: now },
          $setOnInsert: { _id: new ObjectId(), ownerId: item.ownerId, eventId, kind: "reminder",
            sourceType: item.sourceType, sourceId: item.sourceId, createdAt: now, schemaVersion: 1 },
          $inc: { version: 1 } }, { upsert: true, session });
      await reminders.updateOne({ _id: item._id, status: "leased" },
        { $set: { status: "done", leaseUntil: null, updatedAt: now }, $inc: { version: 1 } }, { session });
    });
    return true;
  } catch {
    const dead = item.attempts >= item.maxAttempts;
    await reminders.updateOne({ _id: item._id, status: "leased" }, { $set: {
      status: dead ? "dead" : "queued", leaseUntil: null, dueAt: new Date(Date.now() + Math.min(60000, 1000 * 2 ** item.attempts)),
      lastErrorCode: "DELIVERY_FAILED", updatedAt: new Date() }, $inc: { version: 1 } });
    return true;
  } finally { await session.endSession(); }
}
