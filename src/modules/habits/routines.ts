import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/src/core/db/client";
import { withMutationReceipt } from "@/src/core/db/mutation";
import { dateMinusDays, localDate, validDateOnly, weekday } from "@/src/core/time/local-date";
import { getPreferences } from "@/src/design/preferences";

type Step = { id: string; title: string };
type Routine = { _id: ObjectId; ownerId: string; title: string; steps: Step[]; activeWeekdays: number[];
  createdAt: Date; updatedAt: Date; version: number; schemaVersion: number; deletedAt?: Date };
type Entry = { _id: ObjectId; ownerId: string; routineId: ObjectId; date: string; completedStepIds: string[];
  requiredSteps?: Step[]; createdAt: Date; updatedAt: Date; version: number; schemaVersion: number };
export const createRoutineSchema = z.object({ title: z.string().trim().min(2).max(120),
  steps: z.array(z.string().trim().min(1).max(120)).min(2).max(12),
  activeWeekdays: z.array(z.int().min(0).max(6)).min(1).max(7), operationId: z.uuid() });
export const editRoutineSchema = z.object({ title: z.string().trim().min(2).max(120),
  steps: z.array(z.object({ id: z.uuid().nullable(), title: z.string().trim().min(1).max(120) }))
    .min(2).max(12).refine((value) => {
      const ids = value.map((step) => step.id).filter(Boolean);
      return new Set(ids).size === ids.length;
    }),
  activeWeekdays: z.array(z.int().min(0).max(6)).min(1).max(7),
  expectedVersion: z.int().positive(), operationId: z.uuid() });
export const routineStepSchema = z.object({ date: z.string().refine(validDateOnly),
  stepId: z.uuid(), completed: z.boolean(), expectedVersion: z.int().nonnegative(), operationId: z.uuid() });
export const routineDeleteSchema = z.object({ expectedVersion: z.int().positive(), operationId: z.uuid() });
export const routineCollection = () => getDb().collection<Routine>("routines");
const entries = () => getDb().collection<Entry>("routineEntries");

async function summary(ownerId: string, routine: Routine, today: string) {
  const recent = await entries().find({ ownerId, routineId: routine._id,
    date: { $gte: dateMinusDays(today, 29), $lte: today } }).toArray();
  const current = recent.find((entry) => entry.date === today);
  const completedDays = recent.filter((entry) => (entry.requiredSteps ?? routine.steps)
    .every((step) => entry.completedStepIds.includes(step.id))).length;
  return { id: routine._id.toHexString(), title: routine.title,
    steps: current?.requiredSteps ?? routine.steps, configuredSteps: routine.steps,
    activeWeekdays: routine.activeWeekdays, today, activeToday: Boolean(current) || routine.activeWeekdays.includes(weekday(today)),
    completedStepIds: current?.completedStepIds ?? [], entryVersion: current?.version ?? 0,
    completedDays, version: routine.version,
    history: recent.sort((a, b) => b.date.localeCompare(a.date)).map((entry) => {
      const required = entry.requiredSteps ?? routine.steps;
      return { date: entry.date, completed: required.filter((step) => entry.completedStepIds.includes(step.id)).length,
        total: required.length, complete: required.every((step) => entry.completedStepIds.includes(step.id)) };
    }) };
}
export async function listRoutines(ownerId: string, today: string) {
  const items = await routineCollection().find({ ownerId, deletedAt: { $exists: false } })
    .sort({ updatedAt: -1 }).limit(50).toArray();
  return Promise.all(items.map((item) => summary(ownerId, item, today)));
}
export async function createRoutine(ownerId: string, raw: unknown) {
  const input = createRoutineSchema.parse(raw);
  return withMutationReceipt(ownerId, input.operationId, "routine.create", async (session) => {
    const now = new Date();
    const item: Routine = { _id: new ObjectId(), ownerId, title: input.title,
      steps: input.steps.map((title) => ({ id: crypto.randomUUID(), title })),
      activeWeekdays: [...new Set(input.activeWeekdays)].sort(), createdAt: now, updatedAt: now,
      version: 1, schemaVersion: 1 };
    await routineCollection().insertOne(item, { session });
    return { id: item._id.toHexString(), title: item.title, steps: item.steps,
      activeWeekdays: item.activeWeekdays, version: item.version };
  });
}
export async function editRoutine(ownerId: string, id: string, raw: unknown) {
  const input = editRoutineSchema.parse(raw);
  if (!ObjectId.isValid(id)) throw new Error("ROUTINE_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "routine.edit", async (session) => {
    const previous = await routineCollection().findOne({ _id: new ObjectId(id), ownerId,
      version: input.expectedVersion, deletedAt: { $exists: false } }, { session });
    if (!previous) throw new Error("ROUTINE_NOT_FOUND_OR_CONFLICT");
    const oldIds = new Set(previous.steps.map((step) => step.id));
    if (input.steps.some((step) => step.id && !oldIds.has(step.id))) throw new Error("STEP_NOT_FOUND");
    const steps = input.steps.map((step) => ({ id: step.id ?? crypto.randomUUID(), title: step.title }));
    await entries().updateMany({ ownerId, routineId: previous._id, requiredSteps: { $exists: false } },
      { $set: { requiredSteps: previous.steps } }, { session });
    const updated = await routineCollection().findOneAndUpdate({ _id: previous._id, ownerId,
      version: previous.version, deletedAt: { $exists: false } },
    { $set: { title: input.title, steps, activeWeekdays: [...new Set(input.activeWeekdays)].sort(),
      updatedAt: new Date() }, $inc: { version: 1 } }, { session, returnDocument: "after" });
    if (!updated) throw new Error("ROUTINE_NOT_FOUND_OR_CONFLICT");
    return { id, title: updated.title, steps: updated.steps, activeWeekdays: updated.activeWeekdays,
      version: updated.version };
  });
}
export async function updateRoutineStep(ownerId: string, id: string, raw: unknown) {
  const input = routineStepSchema.parse(raw);
  if (!ObjectId.isValid(id)) throw new Error("ROUTINE_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "routine.step", async (session) => {
    const item = await routineCollection().findOne({ _id: new ObjectId(id), ownerId,
      deletedAt: { $exists: false } }, { session });
    if (!item) throw new Error("ROUTINE_NOT_FOUND");
    const timezone = (await getPreferences(ownerId)).timezone;
    const today = localDate(new Date(), timezone);
    if (input.date > today || input.date < dateMinusDays(today, 30)) throw new Error("DAY_NOT_ACTIVE");
    const previous = await entries().findOne({ ownerId, routineId: item._id, date: input.date }, { session });
    if (!previous && !item.activeWeekdays.includes(weekday(input.date))) throw new Error("DAY_NOT_ACTIVE");
    const requiredSteps = previous?.requiredSteps ?? item.steps;
    if (!requiredSteps.some((step) => step.id === input.stepId)) throw new Error("STEP_NOT_FOUND");
    if ((previous?.version ?? 0) !== input.expectedVersion) throw new Error("VERSION_CONFLICT");
    const completedStepIds = input.completed
      ? [...new Set([...(previous?.completedStepIds ?? []), input.stepId])]
      : (previous?.completedStepIds ?? []).filter((stepId) => stepId !== input.stepId);
    const now = new Date();
    const updated = await entries().findOneAndUpdate({ ownerId, routineId: item._id, date: input.date,
      ...(previous ? { version: previous.version } : {}) },
    { $set: { completedStepIds, updatedAt: now },
      $setOnInsert: { _id: new ObjectId(), ownerId, routineId: item._id, date: input.date,
        requiredSteps, createdAt: now, schemaVersion: 1 }, $inc: { version: 1 } },
    { upsert: true, session, returnDocument: "after" });
    if (!updated) throw new Error("ENTRY_SAVE_FAILED");
    return { completedStepIds: updated.completedStepIds, entryVersion: updated.version,
      complete: requiredSteps.every((step) => updated.completedStepIds.includes(step.id)) };
  });
}
export async function deleteRoutine(ownerId: string, id: string, raw: unknown) {
  const input = routineDeleteSchema.parse(raw);
  if (!ObjectId.isValid(id)) throw new Error("ROUTINE_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "routine.delete", async (session) => {
    const result = await routineCollection().updateOne({ _id: new ObjectId(id), ownerId,
      version: input.expectedVersion, deletedAt: { $exists: false } },
    { $set: { deletedAt: new Date(), updatedAt: new Date() }, $inc: { version: 1 } }, { session });
    if (!result.modifiedCount) throw new Error("ROUTINE_NOT_FOUND_OR_CONFLICT");
    return { deleted: true };
  });
}
