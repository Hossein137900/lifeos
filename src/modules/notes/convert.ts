import { createHash } from "node:crypto";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/src/core/db/client";
import { withMutationReceipt } from "@/src/core/db/mutation";
import { normalizeSearch } from "@/src/core/search/normalize";
import { taskCollection, taskDto, type TaskDocument } from "@/src/modules/goals/repository";
import { noteCollection } from "./service";

export const convertNoteSchema = z.object({ text: z.string().trim().min(1).max(2000),
  expectedVersion: z.int().positive(), operationId: z.uuid() });

export async function convertNoteSelection(ownerId: string, noteId: string, raw: unknown) {
  const input = convertNoteSchema.parse(raw);
  if (!ObjectId.isValid(noteId)) throw new Error("NOTE_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "note.to-task", async (session) => {
    const note = await noteCollection().findOne({ _id: new ObjectId(noteId), ownerId,
      deletedAt: { $exists: false } }, { session });
    if (!note) throw new Error("NOTE_NOT_FOUND");
    if (note.version !== input.expectedVersion) throw new Error("VERSION_CONFLICT");
    if (!note.body.includes(input.text)) throw new Error("TEXT_NOT_FOUND");
    const title = input.text.replace(/^\s*[-*]?\s*\[[ xX]\]\s*/, "").split(/\r?\n/)[0].trim().slice(0, 200);
    if (!title) throw new Error("TEXT_NOT_FOUND");
    const sourceRef = `note:${noteId}:${createHash("sha256").update(input.text).digest("hex")}`;
    const tasks = taskCollection(getDb());
    let task = await tasks.findOne({ ownerId, noteSourceRef: sourceRef }, { session });
    if (task?.deletedAt) throw new Error("TASK_ALREADY_DELETED");
    if (!task) {
      const now = new Date();
      const item: TaskDocument = { _id: new ObjectId(), ownerId, title, titleNormalized: normalizeSearch(title),
        goalId: null, projectId: null, parentId: null, recurrenceId: null, status: "open", priority: "normal",
        dueAt: null, dueDate: null, checklist: [], noteSourceRef: sourceRef,
        createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 };
      await tasks.insertOne(item, { session });
      task = item;
      await getDb().collection("entityLinks").insertOne({ _id: new ObjectId(), ownerId,
        sourceType: "note", sourceId: note._id, targetType: "task", targetId: item._id,
        relationType: "source", createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 }, { session });
    }
    return taskDto(task);
  });
}
