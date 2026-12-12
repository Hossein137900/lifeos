import { Decimal128, ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/src/core/db/client";
import { withMutationReceipt } from "@/src/core/db/mutation";
import { parseDecimal } from "@/src/core/finance/decimal";
import { normalizeSearch } from "@/src/core/search/normalize";
import { validDateOnly } from "@/src/core/time/local-date";
import { goalCollection, goalDto, taskCollection, type GoalDocument } from "./repository";

const dateOnly = z.string().refine(validDateOnly).nullable();
export const goalUpdateSchema = z.object({
  title: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(1000).optional(),
  target: z.string().trim().max(50).nullable().optional(), unit: z.string().trim().max(30).nullable().optional(),
  plan: z.string().trim().max(4000).optional(), startDate: dateOnly.optional(), endDate: dateOnly.optional(),
  archived: z.boolean().optional(), expectedVersion: z.int().positive(), operationId: z.uuid(),
}).refine((value) => !value.startDate || !value.endDate || value.startDate <= value.endDate, { message: "DATE_ORDER" });

export async function updateGoal(ownerId: string, id: string, raw: unknown) {
  const input = goalUpdateSchema.parse(raw);
  if (!ObjectId.isValid(id)) throw new Error("GOAL_NOT_FOUND");
  if (input.target && parseDecimal(input.target).lte(0)) throw new Error("INVALID_TARGET");
  return withMutationReceipt(ownerId, input.operationId, "goal.update", async (session) => {
    const previous = await goalCollection(getDb()).findOne({ _id: new ObjectId(id), ownerId,
      version: input.expectedVersion, deletedAt: { $exists: false } }, { session });
    if (!previous) throw new Error("GOAL_NOT_FOUND_OR_CONFLICT");
    const start = input.startDate === undefined ? previous.startDate : input.startDate;
    const end = input.endDate === undefined ? previous.endDate : input.endDate;
    if (start && end && start > end) throw new Error("DATE_ORDER");
    const now = new Date();
    const changes: Partial<GoalDocument> = { updatedAt: now };
    if (input.title !== undefined) { changes.title = input.title; changes.titleNormalized = normalizeSearch(input.title); }
    if (input.description !== undefined) changes.description = input.description;
    if (input.target !== undefined) changes.target = input.target;
    if (input.unit !== undefined) changes.unit = input.unit;
    if (input.plan !== undefined) changes.plan = input.plan;
    if (input.startDate !== undefined) changes.startDate = input.startDate;
    if (input.endDate !== undefined) changes.endDate = input.endDate;
    if (input.archived === true) changes.archivedAt = now;
    const goal = await goalCollection(getDb()).findOneAndUpdate({ _id: new ObjectId(id), ownerId,
      version: input.expectedVersion, deletedAt: { $exists: false } },
    { $set: changes, $inc: { version: 1 }, ...(input.archived === false ? { $unset: { archivedAt: "" } } : {}) },
    { session, returnDocument: "after" });
    if (!goal) throw new Error("GOAL_NOT_FOUND_OR_CONFLICT");
    return goalDto(goal);
  });
}

export async function deleteGoal(ownerId: string, id: string, expectedVersion: number, operationId: string) {
  if (!ObjectId.isValid(id)) throw new Error("GOAL_NOT_FOUND");
  return withMutationReceipt(ownerId, operationId, "goal.delete", async (session) => {
    const _id = new ObjectId(id);
    const task = await taskCollection(getDb()).findOne({ ownerId, goalId: _id, deletedAt: { $exists: false } }, { session });
    if (task) throw new Error("GOAL_HAS_TASKS");
    const now = new Date();
    const result = await goalCollection(getDb()).updateOne({ _id, ownerId, version: expectedVersion, deletedAt: { $exists: false } },
      { $set: { deletedAt: now, updatedAt: now }, $inc: { version: 1 } }, { session });
    if (result.modifiedCount !== 1) throw new Error("GOAL_NOT_FOUND_OR_CONFLICT");
    await getDb().collection("entityLinks").updateMany({ ownerId, deletedAt: { $exists: false },
      $or: [{ sourceType: "goal", sourceId: _id }, { targetType: "goal", targetId: _id }] },
    { $set: { deletedAt: now, updatedAt: now }, $inc: { version: 1 } }, { session });
    return { deleted: true, id };
  });
}

export const manualProgressSchema = z.object({ delta: z.string().min(1).max(50), operationId: z.uuid() });
export async function addManualProgress(ownerId: string, goalId: string, raw: unknown) {
  const input = manualProgressSchema.parse(raw);
  if (!ObjectId.isValid(goalId)) throw new Error("GOAL_NOT_FOUND");
  const delta = parseDecimal(input.delta);
  if (delta.isZero()) throw new Error("ZERO_PROGRESS");
  return withMutationReceipt(ownerId, input.operationId, "goal.progress", async (session) => {
    const goal = await goalCollection(getDb()).findOne({ _id: new ObjectId(goalId), ownerId,
      deletedAt: { $exists: false } }, { session });
    if (!goal) throw new Error("GOAL_NOT_FOUND");
    const now = new Date();
    await getDb().collection("goalProgress").insertOne({ _id: new ObjectId(), ownerId,
      goalId: goal._id, delta: Decimal128.fromString(delta.toString()), sourceRef: `manual:${input.operationId}`,
      occurredAt: now, createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 }, { session });
    return { goalId, delta: delta.toString() };
  });
}

export async function goalProgress(ownerId: string, goalId: string) {
  const entries = await getDb().collection<{ delta: Decimal128 }>("goalProgress")
    .find({ ownerId, goalId: new ObjectId(goalId) }).toArray();
  return entries.reduce((sum, item) => sum.plus(item.delta.toString()), parseDecimal("0")).toString();
}
