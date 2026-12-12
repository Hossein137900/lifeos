import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/src/core/db/client";
import { withMutationReceipt } from "@/src/core/db/mutation";
import { goalCollection, taskCollection } from "@/src/modules/goals/repository";

export type ProjectDocument = { _id: ObjectId; ownerId: string; title: string; status: "active" | "paused" | "done";
  goalId: ObjectId | null; createdAt: Date; updatedAt: Date; version: number; schemaVersion: number; deletedAt?: Date };
export const projectInputSchema = z.object({ title: z.string().trim().min(2).max(120),
  goalId: z.string().regex(/^[0-9a-f]{24}$/i).nullable().optional(), operationId: z.uuid() });
export const projectUpdateSchema = projectInputSchema.omit({ operationId: true }).partial().extend({
  status: z.enum(["active", "paused", "done"]).optional(), expectedVersion: z.int().positive(), operationId: z.uuid(),
});

export const projectCollection = () => getDb().collection<ProjectDocument>("projects");
export const projectDto = (item: ProjectDocument) => ({ id: item._id.toHexString(), title: item.title, status: item.status,
  goalId: item.goalId?.toHexString() ?? null, version: item.version, updatedAt: item.updatedAt.toISOString() });

export async function createProject(ownerId: string, raw: unknown) {
  const input = projectInputSchema.parse(raw);
  return withMutationReceipt(ownerId, input.operationId, "project.create", async (session) => {
    if (input.goalId && !await goalCollection(getDb()).findOne({ _id: new ObjectId(input.goalId), ownerId, deletedAt: { $exists: false } }, { session })) throw new Error("GOAL_NOT_FOUND");
    const now = new Date();
    const item: ProjectDocument = { _id: new ObjectId(), ownerId, title: input.title, goalId: input.goalId ? new ObjectId(input.goalId) : null,
      status: "active", createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 };
    await projectCollection().insertOne(item, { session });
    return projectDto(item);
  });
}
export async function updateProject(ownerId: string, id: string, raw: unknown) {
  const input = projectUpdateSchema.parse(raw);
  if (!ObjectId.isValid(id)) throw new Error("PROJECT_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "project.update", async (session) => {
    if (input.goalId && !await goalCollection(getDb()).findOne({ _id: new ObjectId(input.goalId), ownerId, deletedAt: { $exists: false } }, { session })) throw new Error("GOAL_NOT_FOUND");
    const changes: Partial<ProjectDocument> = { updatedAt: new Date() };
    if (input.title !== undefined) changes.title = input.title;
    if (input.status !== undefined) changes.status = input.status;
    if (input.goalId !== undefined) changes.goalId = input.goalId ? new ObjectId(input.goalId) : null;
    const item = await projectCollection().findOneAndUpdate({ _id: new ObjectId(id), ownerId, version: input.expectedVersion,
      deletedAt: { $exists: false } }, { $set: changes, $inc: { version: 1 } }, { session, returnDocument: "after" });
    if (!item) throw new Error("PROJECT_NOT_FOUND_OR_CONFLICT");
    return projectDto(item);
  });
}
export async function deleteProject(ownerId: string, id: string, expectedVersion: number, operationId: string) {
  if (!ObjectId.isValid(id)) throw new Error("PROJECT_NOT_FOUND");
  return withMutationReceipt(ownerId, operationId, "project.delete", async (session) => {
    const _id = new ObjectId(id);
    if (await taskCollection(getDb()).findOne({ ownerId, projectId: _id, deletedAt: { $exists: false } }, { session })) throw new Error("PROJECT_HAS_TASKS");
    const now = new Date();
    const result = await projectCollection().updateOne({ _id, ownerId, version: expectedVersion, deletedAt: { $exists: false } },
      { $set: { deletedAt: now, updatedAt: now }, $inc: { version: 1 } }, { session });
    if (!result.modifiedCount) throw new Error("PROJECT_NOT_FOUND_OR_CONFLICT");
    await getDb().collection("entityLinks").updateMany({ ownerId, deletedAt: { $exists: false },
      $or: [{ sourceType: "project", sourceId: _id }, { targetType: "project", targetId: _id }] },
    { $set: { deletedAt: now, updatedAt: now }, $inc: { version: 1 } }, { session });
    return { deleted: true, id };
  });
}
