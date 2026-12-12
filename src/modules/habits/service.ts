import { Decimal128, ObjectId, type ClientSession } from "mongodb";
import { z } from "zod";
import { getDb } from "@/src/core/db/client";
import { withMutationReceipt } from "@/src/core/db/mutation";
import { goalCollection } from "@/src/modules/goals/repository";
import { dateMinusDays, localDate, validDateOnly, weekday } from "@/src/core/time/local-date";
import { getPreferences } from "@/src/design/preferences";

const dateOnly = z.string().refine(validDateOnly, "Invalid date");
export type HabitDocument = { _id: ObjectId; ownerId: string; title: string; targetCount: number; unit: string;
  activeWeekdays: number[]; restDates: string[]; pauseHistory: { startDate: string; endDate: string | null }[];
  goalId: ObjectId | null; createdAt: Date; updatedAt: Date; version: number; schemaVersion: number; deletedAt?: Date };
export type HabitEntry = { _id: ObjectId; ownerId: string; habitId: ObjectId; occurrenceDate: string; count: number;
  createdAt: Date; updatedAt: Date; version: number; schemaVersion: number };
const fields = z.object({ title: z.string().trim().min(2).max(120), targetCount: z.int().min(1).max(1000),
  unit: z.string().trim().min(1).max(30), activeWeekdays: z.array(z.int().min(0).max(6)).min(1).max(7),
  restDates: z.array(dateOnly).max(366), goalId: z.string().regex(/^[0-9a-f]{24}$/i).nullable() });
export const createHabitSchema = fields.extend({ operationId: z.uuid() });
export const updateHabitSchema = fields.partial().extend({ paused: z.boolean().optional(),
  expectedVersion: z.int().positive(), operationId: z.uuid() });
export const habitEntrySchema = z.object({ occurrenceDate: dateOnly, count: z.int().min(0).max(1000),
  expectedVersion: z.int().nonnegative(), operationId: z.uuid() });
export const habitCollection = () => getDb().collection<HabitDocument>("habits");
export const habitEntryCollection = () => getDb().collection<HabitEntry>("habitEntries");
export const habitDto = (item: HabitDocument) => ({ id: item._id.toHexString(), title: item.title,
  targetCount: item.targetCount, unit: item.unit, activeWeekdays: item.activeWeekdays, restDates: item.restDates,
  paused: item.pauseHistory.at(-1)?.endDate === null, goalId: item.goalId?.toHexString() ?? null, version: item.version });

export function isScheduled(item: HabitDocument, date: string): boolean {
  return item.activeWeekdays.includes(weekday(date)) && !item.restDates.includes(date) &&
    !item.pauseHistory.some((range) => range.startDate <= date && (range.endDate === null || date < range.endDate));
}

async function resyncHabitProgress(ownerId: string, item: HabitDocument, session: ClientSession) {
  const prefix = `habit:${item._id.toHexString()}:`;
  const now = new Date();
  await getDb().collection("goalProgress").updateMany({ ownerId, sourceRef: { $regex: `^${prefix}` } },
    { $set: { delta: Decimal128.fromString("0"), updatedAt: now }, $inc: { version: 1 } }, { session });
  if (!item.goalId) return;
  const entries = await habitEntryCollection().find({ ownerId, habitId: item._id }, { session }).toArray();
  for (const entry of entries) {
    const sourceRef = `${prefix}${entry.occurrenceDate}`;
    await getDb().collection("goalProgress").updateOne({ ownerId, sourceRef },
      { $set: { goalId: item.goalId, delta: Decimal128.fromString(isScheduled(item, entry.occurrenceDate) && entry.count >= item.targetCount ? "1" : "0"),
        occurredAt: entry.updatedAt, updatedAt: now }, $setOnInsert: { _id: new ObjectId(), ownerId, sourceRef,
        createdAt: now, schemaVersion: 1 }, $inc: { version: 1 } }, { upsert: true, session });
  }
}

async function validateGoal(ownerId: string, goalId: string | null | undefined, session: ClientSession) {
  if (goalId && !await goalCollection(getDb()).findOne({ _id: new ObjectId(goalId), ownerId,
    deletedAt: { $exists: false } }, { session })) throw new Error("GOAL_NOT_FOUND");
}

export async function createHabit(ownerId: string, raw: unknown) {
  const input = createHabitSchema.parse(raw);
  return withMutationReceipt(ownerId, input.operationId, "habit.create", async (session) => {
    await validateGoal(ownerId, input.goalId, session);
    const now = new Date();
    const item: HabitDocument = { _id: new ObjectId(), ownerId, title: input.title, targetCount: input.targetCount,
      unit: input.unit, activeWeekdays: [...new Set(input.activeWeekdays)].sort(), restDates: [...new Set(input.restDates)].sort(),
      pauseHistory: [], goalId: input.goalId ? new ObjectId(input.goalId) : null,
      createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 };
    await habitCollection().insertOne(item, { session });
    return habitDto(item);
  });
}

export async function updateHabit(ownerId: string, id: string, raw: unknown) {
  const input = updateHabitSchema.parse(raw);
  if (!ObjectId.isValid(id)) throw new Error("HABIT_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "habit.update", async (session) => {
    await validateGoal(ownerId, input.goalId, session);
    const previous = await habitCollection().findOne({ _id: new ObjectId(id), ownerId, version: input.expectedVersion,
      deletedAt: { $exists: false } }, { session });
    if (!previous) throw new Error("HABIT_NOT_FOUND_OR_CONFLICT");
    const changes: Partial<HabitDocument> = { updatedAt: new Date() };
    if (input.title !== undefined) changes.title = input.title;
    if (input.targetCount !== undefined) changes.targetCount = input.targetCount;
    if (input.unit !== undefined) changes.unit = input.unit;
    if (input.activeWeekdays !== undefined) changes.activeWeekdays = [...new Set(input.activeWeekdays)].sort();
    if (input.restDates !== undefined) changes.restDates = [...new Set(input.restDates)].sort();
    if (input.goalId !== undefined) changes.goalId = input.goalId ? new ObjectId(input.goalId) : null;
    if (input.paused !== undefined) {
      const timezone = (await getPreferences(ownerId)).timezone;
      const day = localDate(new Date(), timezone);
      const history = [...previous.pauseHistory];
      const current = history.at(-1);
      if (input.paused && current?.endDate !== null) history.push({ startDate: day, endDate: null });
      if (!input.paused && current?.endDate === null) history[history.length - 1] = { ...current, endDate: day };
      changes.pauseHistory = history;
    }
    const updated = await habitCollection().findOneAndUpdate({ _id: previous._id, ownerId, version: previous.version },
      { $set: changes, $inc: { version: 1 } }, { session, returnDocument: "after" });
    if (!updated) throw new Error("HABIT_NOT_FOUND_OR_CONFLICT");
    if ([input.goalId, input.targetCount, input.activeWeekdays, input.restDates, input.paused].some((value) => value !== undefined)) await resyncHabitProgress(ownerId, updated, session);
    return habitDto(updated);
  });
}

export async function recordHabit(ownerId: string, habitId: string, raw: unknown) {
  const input = habitEntrySchema.parse(raw);
  if (!ObjectId.isValid(habitId)) throw new Error("HABIT_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "habit.record", async (session) => {
    const item = await habitCollection().findOne({ _id: new ObjectId(habitId), ownerId, deletedAt: { $exists: false } }, { session });
    if (!item) throw new Error("HABIT_NOT_FOUND");
    const current = await habitEntryCollection().findOne({ ownerId, habitId: item._id, occurrenceDate: input.occurrenceDate }, { session });
    if ((current?.version ?? 0) !== input.expectedVersion) throw new Error("VERSION_CONFLICT");
    const now = new Date();
    const entry = await habitEntryCollection().findOneAndUpdate({ ownerId, habitId: item._id, occurrenceDate: input.occurrenceDate },
      { $set: { count: input.count, updatedAt: now }, $setOnInsert: { _id: new ObjectId(), createdAt: now, schemaVersion: 1 },
        $inc: { version: 1 } }, { upsert: true, session, returnDocument: "after" });
    if (!entry) throw new Error("ENTRY_SAVE_FAILED");
    if (item.goalId) {
      const sourceRef = `habit:${habitId}:${input.occurrenceDate}`;
      await getDb().collection("goalProgress").updateOne({ ownerId, sourceRef },
        { $set: { goalId: item.goalId, delta: Decimal128.fromString(isScheduled(item, input.occurrenceDate) && input.count >= item.targetCount ? "1" : "0"),
          occurredAt: now, updatedAt: now }, $setOnInsert: { _id: new ObjectId(), ownerId, sourceRef,
          createdAt: now, schemaVersion: 1 }, $inc: { version: 1 } }, { upsert: true, session });
    }
    return { id: entry._id.toHexString(), count: entry.count, version: entry.version, occurrenceDate: entry.occurrenceDate };
  });
}

export async function habitSummary(ownerId: string, item: HabitDocument, today: string) {
  const entries = await habitEntryCollection().find({ ownerId, habitId: item._id,
    occurrenceDate: { $gte: dateMinusDays(today, 365), $lte: today } }).toArray();
  const byDay = new Map(entries.map((entry) => [entry.occurrenceDate, entry]));
  let streak = 0;
  for (let offset = 0; offset < 365; offset++) {
    const day = dateMinusDays(today, offset);
    if (!isScheduled(item, day)) continue;
    const entry = byDay.get(day);
    if (!entry || entry.count < item.targetCount) { if (offset === 0) continue; break; }
    streak++;
  }
  const todayEntry = byDay.get(today);
  return { ...habitDto(item), todayCount: todayEntry?.count ?? 0, todayVersion: todayEntry?.version ?? 0,
    todayScheduled: isScheduled(item, today), streak, today };
}

export async function deleteHabit(ownerId: string, id: string, expectedVersion: number, operationId: string) {
  if (!ObjectId.isValid(id)) throw new Error("HABIT_NOT_FOUND");
  return withMutationReceipt(ownerId, operationId, "habit.delete", async (session) => {
    const now = new Date(); const _id = new ObjectId(id);
    const result = await habitCollection().updateOne({ _id, ownerId, version: expectedVersion, deletedAt: { $exists: false } },
      { $set: { deletedAt: now, updatedAt: now }, $inc: { version: 1 } }, { session });
    if (!result.modifiedCount) throw new Error("HABIT_NOT_FOUND_OR_CONFLICT");
    await getDb().collection("goalProgress").updateMany({ ownerId, sourceRef: { $regex: `^habit:${id}:` } },
      { $set: { delta: Decimal128.fromString("0"), updatedAt: now }, $inc: { version: 1 } }, { session });
    return { deleted: true, id };
  });
}
