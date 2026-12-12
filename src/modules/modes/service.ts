import { randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/src/core/db/client";
import { withMutationReceipt } from "@/src/core/db/mutation";
import { getPreferences, type Preferences } from "@/src/design/preferences";
import { themes } from "@/src/design/themes";
import { widgetIds, type WidgetId, type Widget } from "@/src/modules/dashboard/widgets";
import { modules } from "@/src/core/modules/registry";
import { dateMinusDays, localDate } from "@/src/core/time/local-date";
import { occurrencesBetween, resolveLocalDateTime } from "@/src/core/time/recurrence";

const shortcutIds = modules.filter((item) => item.route !== null).map((item) => item.id);
export const modeSchema = z.object({ name: z.string().trim().min(2).max(40),
  themeId: z.string().min(1).max(64),
  widgets: z.array(z.object({ id: z.enum(widgetIds), size: z.enum(["small", "wide"]) })).max(7)
    .refine((value) => new Set(value.map((item) => item.id)).size === value.length),
  shortcuts: z.array(z.enum(shortcutIds as [string, ...string[]])).max(6)
    .refine((value) => new Set(value).size === value.length),
  notificationPolicy: z.enum(["normal", "quiet"]), operationId: z.uuid() });
export const modeActionSchema = z.object({ action: z.enum(["activate", "delete"]),
  expectedVersion: z.int().positive().optional(), operationId: z.uuid() });
export const modeScheduleSchema = z.object({ modeId: z.string().trim().min(1).max(64),
  localTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  weekdays: z.array(z.int().min(0).max(6)).max(7)
    .refine((value) => new Set(value).size === value.length), operationId: z.uuid() });
export const modeScheduleActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("enable"), expectedVersion: z.int().positive(), operationId: z.uuid() }),
  z.object({ action: z.literal("disable"), expectedVersion: z.int().positive(), operationId: z.uuid() }),
  z.object({ action: z.literal("delete"), expectedVersion: z.int().positive(), operationId: z.uuid() }),
]);
export type Mode = { id: string; nameFa: string; nameEn: string; themeId: string;
  widgets: Widget[]; shortcuts: string[]; notificationPolicy: "normal" | "quiet";
  version: number; custom: boolean };
const presetModes: Record<string, Mode> = {
  default: { id: "default", nameFa: "پیش‌فرض", nameEn: "Default", themeId: "obsidian",
    widgets: [], shortcuts: ["F03", "F06", "F08"], notificationPolicy: "normal", version: 1, custom: false },
  work: { id: "work", nameFa: "کار", nameEn: "Work", themeId: "midnight-blue",
    widgets: [{ id: "today", size: "wide" }, { id: "next", size: "small" }, { id: "budget", size: "small" }],
    shortcuts: ["F06", "F08", "F07"], notificationPolicy: "normal", version: 1, custom: false },
  study: { id: "study", nameFa: "مطالعه", nameEn: "Study", themeId: "indigo",
    widgets: [{ id: "reading", size: "wide" }, { id: "today", size: "small" }],
    shortcuts: ["F18", "F11", "F12", "F19"], notificationPolicy: "quiet", version: 1, custom: false },
  travel: { id: "travel", nameFa: "سفر", nameEn: "Travel", themeId: "deep-ocean",
    widgets: [{ id: "weather", size: "wide" }, { id: "next", size: "small" }],
    shortcuts: ["F17", "F08", "F22"], notificationPolicy: "normal", version: 1, custom: false },
  rest: { id: "rest", nameFa: "استراحت", nameEn: "Rest", themeId: "rose-glass",
    widgets: [{ id: "habits", size: "small" }, { id: "reading", size: "small" }],
    shortcuts: ["F10", "F19", "F18"], notificationPolicy: "quiet", version: 1, custom: false },
};
type ModeDoc = { _id: ObjectId; ownerId: string; name: string; themeId: string;
  widgets: Widget[]; shortcuts: string[]; notificationPolicy: "normal" | "quiet";
  createdAt: Date; updatedAt: Date; deletedAt?: Date; version: number; schemaVersion: number };
const modes = () => getDb().collection<ModeDoc>("modes");
type ModeScheduleDoc = { _id: ObjectId; ownerId: string; modeId: string; localTime: string;
  weekdays: number[]; timezone: string; enabled: boolean; nextRunAt: Date;
  nextOperationId: string; leaseUntil: Date | null; lastRunAt: Date | null; lastError: string | null;
  createdAt: Date; updatedAt: Date; deletedAt?: Date; version: number; schemaVersion: number };
export const modeScheduleCollection = () => getDb().collection<ModeScheduleDoc>("modeSchedules");
const scheduleDto = (item: ModeScheduleDoc) => ({ id: item._id.toHexString(), modeId: item.modeId,
  localTime: item.localTime, weekdays: item.weekdays, timezone: item.timezone,
  enabled: item.enabled, nextRunAt: item.nextRunAt.toISOString(),
  lastRunAt: item.lastRunAt?.toISOString() ?? null, lastError: item.lastError, version: item.version });
const dto = (doc: ModeDoc): Mode => ({ id: doc._id.toHexString(), nameFa: doc.name, nameEn: doc.name,
  themeId: doc.themeId, widgets: doc.widgets, shortcuts: doc.shortcuts,
  notificationPolicy: doc.notificationPolicy, version: doc.version, custom: true });
export async function activeMode(ownerId: string): Promise<Mode> {
  const { activeModeId } = await getPreferences(ownerId);
  if (presetModes[activeModeId]) return presetModes[activeModeId];
  if (ObjectId.isValid(activeModeId)) {
    const doc = await modes().findOne({ _id: new ObjectId(activeModeId), ownerId, deletedAt: { $exists: false } });
    if (doc) return dto(doc);
  }
  return presetModes.default;
}
export async function modesOverview(ownerId: string) {
  const prefs = await getPreferences(ownerId);
  const custom = await modes().find({ ownerId, deletedAt: { $exists: false } }).sort({ createdAt: -1 }).limit(30).toArray();
  const schedules = await modeScheduleCollection().find({ ownerId, deletedAt: { $exists: false } })
    .sort({ createdAt: -1 }).limit(30).toArray();
  return { activeModeId: prefs.activeModeId, modes: [...Object.values(presetModes), ...custom.map(dto)],
    schedules: schedules.map(scheduleDto) };
}
async function validateTheme(ownerId: string, themeId: string) {
  if (Object.hasOwn(themes, themeId)) return;
  if (!ObjectId.isValid(themeId) || !await getDb().collection("themes")
    .findOne({ _id: new ObjectId(themeId), ownerId, deletedAt: { $exists: false } })) throw new Error("THEME_NOT_FOUND");
}
export async function createMode(ownerId: string, raw: unknown) {
  const input = modeSchema.parse(raw);
  return withMutationReceipt(ownerId, input.operationId, "mode.create", async (session) => {
    await validateTheme(ownerId, input.themeId);
    const now = new Date();
    const doc: ModeDoc = { _id: new ObjectId(), ownerId, name: input.name, themeId: input.themeId,
      widgets: input.widgets as { id: WidgetId; size: Widget["size"] }[], shortcuts: input.shortcuts,
      notificationPolicy: input.notificationPolicy, createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 };
    await modes().insertOne(doc, { session });
    return dto(doc);
  });
}
export async function modeAction(ownerId: string, id: string, raw: unknown) {
  const input = modeActionSchema.parse(raw);
  return withMutationReceipt(ownerId, input.operationId, `mode.${input.action}`, async (session) => {
    let mode: Mode | null = presetModes[id] ?? null;
    let custom: ModeDoc | null = null;
    if (!mode && ObjectId.isValid(id)) {
      custom = await modes().findOne({ _id: new ObjectId(id), ownerId, deletedAt: { $exists: false } }, { session });
      mode = custom && dto(custom);
    }
    if (!mode) throw new Error("MODE_NOT_FOUND");
    const now = new Date();
    if (input.action === "delete") {
      if (!custom || custom.version !== input.expectedVersion) throw new Error("MODE_NOT_FOUND_OR_CONFLICT");
      await modes().updateOne({ _id: custom._id, ownerId, version: custom.version },
        { $set: { deletedAt: now, updatedAt: now }, $inc: { version: 1 } }, { session });
      await modeScheduleCollection().updateMany({ ownerId, modeId: id, enabled: true,
        deletedAt: { $exists: false } }, { $set: { enabled: false, leaseUntil: null,
        lastError: "MODE_DELETED", updatedAt: now }, $inc: { version: 1 } }, { session });
    } else await validateTheme(ownerId, mode.themeId);
    const prefs = getDb().collection<Preferences>("userPreferences");
    if (input.action === "activate") await prefs.updateOne({ ownerId },
      { $set: { activeModeId: id, updatedAt: now }, $setOnInsert: { ownerId, locale: "fa",
        timezone: "Asia/Tehran", currencyDisplay: "IRT", enabledModules: ["F02", "F06", "F07", "F09", "F25"],
        activeThemeId: "obsidian", createdAt: now, schemaVersion: 1 }, $inc: { version: 1 } },
      { upsert: true, session });
    else await prefs.updateOne({ ownerId, activeModeId: id },
      { $set: { activeModeId: "default", updatedAt: now }, $inc: { version: 1 } }, { session });
    if (input.action === "delete" || mode.notificationPolicy === "normal")
      await getDb().collection("pushDeliveries").updateMany({ ownerId, status: "queued", deferredByMode: true },
        { $set: { runAt: now, deferredByMode: false, updatedAt: now } }, { session });
    return { activeModeId: input.action === "activate" ? id : "default" };
  });
}

function nextScheduleRun(localTime: string, weekdays: number[], timezone: string, after: Date): Date {
  const start = localDate(after, timezone);
  const dates = occurrencesBetween({ startDate: start, calendar: "gregorian",
    frequency: weekdays.length ? "weekly" : "daily", interval: 1, weekdays,
    monthEndPolicy: "last-day", untilDate: null }, start, dateMinusDays(start, -8));
  for (const date of dates) {
    const instant = resolveLocalDateTime(date, localTime, timezone).instant;
    if (instant > after) return instant;
  }
  throw new Error("MODE_SCHEDULE_UNRESOLVABLE");
}
async function ownedScheduleMode(ownerId: string, modeId: string) {
  if (presetModes[modeId]) return presetModes[modeId];
  if (!ObjectId.isValid(modeId)) return null;
  const custom = await modes().findOne({ _id: new ObjectId(modeId), ownerId,
    deletedAt: { $exists: false } });
  return custom ? dto(custom) : null;
}
export async function createModeSchedule(ownerId: string, raw: unknown) {
  const input = modeScheduleSchema.parse(raw);
  return withMutationReceipt(ownerId, input.operationId, "mode.schedule.create", async (session) => {
    const mode = await ownedScheduleMode(ownerId, input.modeId);
    if (!mode) throw new Error("MODE_NOT_FOUND");
    await validateTheme(ownerId, mode.themeId);
    const { timezone } = await getPreferences(ownerId);
    const now = new Date();
    const item: ModeScheduleDoc = { _id: new ObjectId(), ownerId, modeId: input.modeId,
      localTime: input.localTime, weekdays: input.weekdays, timezone, enabled: true,
      nextRunAt: nextScheduleRun(input.localTime, input.weekdays, timezone, now),
      nextOperationId: randomUUID(), leaseUntil: null, lastRunAt: null, lastError: null,
      createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 };
    await modeScheduleCollection().insertOne(item, { session });
    return scheduleDto(item);
  });
}
export async function changeModeSchedule(ownerId: string, id: string, raw: unknown) {
  const input = modeScheduleActionSchema.parse(raw);
  if (!ObjectId.isValid(id)) throw new Error("MODE_SCHEDULE_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, `mode.schedule.${input.action}`, async (session) => {
    const item = await modeScheduleCollection().findOne({ _id: new ObjectId(id), ownerId,
      version: input.expectedVersion, deletedAt: { $exists: false } }, { session });
    if (!item) throw new Error("MODE_SCHEDULE_NOT_FOUND_OR_CONFLICT");
    if (input.action === "enable" && !await ownedScheduleMode(ownerId, item.modeId))
      throw new Error("MODE_NOT_FOUND");
    const now = new Date();
    const updated = await modeScheduleCollection().findOneAndUpdate({ _id: item._id, ownerId,
      version: item.version, deletedAt: { $exists: false } },
    { $set: { ...(input.action === "delete" ? { deletedAt: now, enabled: false } :
      { enabled: input.action === "enable" }),
      ...(input.action === "enable" ? { nextRunAt: nextScheduleRun(item.localTime, item.weekdays,
        item.timezone, now), nextOperationId: randomUUID(), lastError: null } : {}),
      leaseUntil: null, updatedAt: now }, $inc: { version: 1 } },
    { session, returnDocument: "after" });
    if (!updated) throw new Error("MODE_SCHEDULE_NOT_FOUND_OR_CONFLICT");
    return scheduleDto(updated);
  });
}
export async function processOneModeSchedule(now = new Date()): Promise<boolean> {
  const lease = new Date(now.getTime() + 60000);
  const item = await modeScheduleCollection().findOneAndUpdate({ enabled: true,
    deletedAt: { $exists: false }, nextRunAt: { $lte: now },
    $or: [{ leaseUntil: null }, { leaseUntil: { $lte: now } }] },
  { $set: { leaseUntil: lease, updatedAt: now }, $inc: { version: 1 } },
  { sort: { nextRunAt: 1 }, returnDocument: "after" });
  if (!item) return false;
  try {
    const user = await getDb().collection<{ _id: string }>("user").findOne({ _id: item.ownerId });
    if (!user) throw new Error("OWNER_NOT_FOUND");
    await modeAction(item.ownerId, item.modeId, { action: "activate", operationId: item.nextOperationId });
    await modeScheduleCollection().updateOne({ _id: item._id, ownerId: item.ownerId,
      version: item.version, enabled: true, leaseUntil: lease },
    { $set: { nextRunAt: nextScheduleRun(item.localTime, item.weekdays, item.timezone, now),
      nextOperationId: randomUUID(), lastRunAt: now, lastError: null, leaseUntil: null,
      updatedAt: now }, $inc: { version: 1 } });
  } catch (reason) {
    const code = reason instanceof Error ? reason.message : "MODE_SCHEDULE_FAILED";
    const permanent = ["MODE_NOT_FOUND", "THEME_NOT_FOUND", "OWNER_NOT_FOUND"].includes(code);
    await modeScheduleCollection().updateOne({ _id: item._id, ownerId: item.ownerId,
      version: item.version, leaseUntil: lease },
    { $set: { enabled: permanent ? false : item.enabled, lastError: code,
      leaseUntil: permanent ? null : new Date(now.getTime() + 60000), updatedAt: now },
      $inc: { version: 1 } });
  }
  return true;
}
