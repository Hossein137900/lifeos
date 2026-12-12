import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/src/core/db/client";
import { withMutationReceipt } from "@/src/core/db/mutation";
import { taskCollection } from "@/src/modules/goals/repository";

export type FocusDocument = { _id: ObjectId; ownerId: string; kind: "focus" | "break"; taskId: ObjectId | null; bookId: ObjectId | null;
  projectId?: ObjectId | null; targetMinutes?: number | null;
  startedAt: Date; pausedAt: Date | null; pausedMs: number; endedAt: Date | null; active: boolean;
  createdAt: Date; updatedAt: Date; version: number; schemaVersion: number };
export const startFocusSchema = z.object({ kind: z.enum(["focus", "break"]).default("focus"),
  taskId: z.string().regex(/^[0-9a-f]{24}$/i).nullable().default(null),
  bookId: z.string().regex(/^[0-9a-f]{24}$/i).nullable().default(null),
  projectId: z.string().regex(/^[0-9a-f]{24}$/i).nullable().default(null),
  targetMinutes: z.int().min(1).max(240).nullable().default(null), operationId: z.uuid() });
export const focusActionSchema = z.object({ action: z.enum(["pause", "resume", "end"]),
  expectedVersion: z.int().positive(), operationId: z.uuid() });
export const focusCollection = () => getDb().collection<FocusDocument>("focusSessions");
export function elapsedMs(item: FocusDocument, now = new Date()): number {
  const end = item.endedAt ?? now;
  const currentPause = item.pausedAt && !item.endedAt ? Math.max(0, end.getTime() - item.pausedAt.getTime()) : 0;
  return Math.max(0, end.getTime() - item.startedAt.getTime() - item.pausedMs - currentPause);
}
export const focusDto = (item: FocusDocument, now = new Date()) => ({ id: item._id.toHexString(), kind: item.kind,
  taskId: item.taskId?.toHexString() ?? null, bookId: item.bookId?.toHexString() ?? null,
  projectId: item.projectId?.toHexString() ?? null, targetMinutes: item.targetMinutes ?? null,
  startedAt: item.startedAt.toISOString(), pausedAt: item.pausedAt?.toISOString() ?? null,
  endedAt: item.endedAt?.toISOString() ?? null, pausedMs: item.pausedMs, active: item.active,
  elapsedMs: elapsedMs(item, now), serverNow: now.toISOString(), version: item.version });

export async function startFocus(ownerId: string, raw: unknown) {
  const input = startFocusSchema.parse(raw);
  return withMutationReceipt(ownerId, input.operationId, "focus.start", async (session) => {
    if (input.taskId && !await taskCollection(getDb()).findOne({ _id: new ObjectId(input.taskId), ownerId,
      deletedAt: { $exists: false } }, { session })) throw new Error("TASK_NOT_FOUND");
    if (input.bookId && !await getDb().collection("books").findOne({ _id: new ObjectId(input.bookId), ownerId,
      deletedAt: { $exists: false } }, { session })) throw new Error("BOOK_NOT_FOUND");
    if (input.projectId && !await getDb().collection("projects").findOne({ _id: new ObjectId(input.projectId), ownerId,
      deletedAt: { $exists: false } }, { session })) throw new Error("PROJECT_NOT_FOUND");
    if (await focusCollection().findOne({ ownerId, active: true }, { session })) throw new Error("FOCUS_ALREADY_ACTIVE");
    const now = new Date();
    const item: FocusDocument = { _id: new ObjectId(), ownerId, kind: input.kind,
      taskId: input.taskId ? new ObjectId(input.taskId) : null, bookId: input.bookId ? new ObjectId(input.bookId) : null,
      projectId: input.projectId ? new ObjectId(input.projectId) : null, targetMinutes: input.targetMinutes,
      startedAt: now, pausedAt: null, pausedMs: 0, endedAt: null, active: true,
      createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 };
    await focusCollection().insertOne(item, { session });
    return focusDto(item, now);
  });
}

export async function focusAction(ownerId: string, id: string, raw: unknown) {
  const input = focusActionSchema.parse(raw);
  if (!ObjectId.isValid(id)) throw new Error("FOCUS_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, `focus.${input.action}`, async (session) => {
    const current = await focusCollection().findOne({ _id: new ObjectId(id), ownerId, active: true,
      version: input.expectedVersion }, { session });
    if (!current) throw new Error("FOCUS_NOT_FOUND_OR_CONFLICT");
    const now = new Date();
    const changes: Partial<FocusDocument> = { updatedAt: now };
    if (input.action === "pause") {
      if (current.pausedAt) throw new Error("ALREADY_PAUSED");
      changes.pausedAt = now;
    } else if (input.action === "resume") {
      if (!current.pausedAt) throw new Error("NOT_PAUSED");
      changes.pausedMs = current.pausedMs + Math.max(0, now.getTime() - current.pausedAt.getTime());
      changes.pausedAt = null;
    } else {
      changes.pausedMs = current.pausedMs + (current.pausedAt ? Math.max(0, now.getTime() - current.pausedAt.getTime()) : 0);
      changes.pausedAt = null;
      changes.endedAt = now;
      changes.active = false;
    }
    const updated = await focusCollection().findOneAndUpdate({ _id: current._id, ownerId, active: true, version: current.version },
      { $set: changes, $inc: { version: 1 } }, { session, returnDocument: "after" });
    if (!updated) throw new Error("FOCUS_NOT_FOUND_OR_CONFLICT");
    return focusDto(updated, now);
  });
}
