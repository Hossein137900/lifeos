import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/src/core/db/client";
import { withMutationReceipt } from "@/src/core/db/mutation";
import { normalizeSearch } from "@/src/core/search/normalize";

export type NoteDocument = { _id: ObjectId; ownerId: string; title: string; body: string; searchText: string;
  journalDate: string | null; tags: string[]; contentVersion: number; createdAt: Date; updatedAt: Date;
  version: number; schemaVersion: number; deletedAt?: Date };

const fields = z.object({ title: z.string().trim().min(1).max(200), body: z.string().max(200000),
  journalDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]) });
export const createNoteSchema = fields.extend({ operationId: z.uuid() });
export const updateNoteSchema = fields.partial().extend({ expectedVersion: z.int().positive(), operationId: z.uuid() });
export const noteCollection = () => getDb().collection<NoteDocument>("notes");
export function noteDto(note: NoteDocument) {
  return { id: note._id.toHexString(), title: note.title, body: note.body, journalDate: note.journalDate,
    tags: note.tags, version: note.version, contentVersion: note.contentVersion, updatedAt: note.updatedAt.toISOString() };
}
export async function createNote(ownerId: string, raw: unknown) {
  const input = createNoteSchema.parse(raw);
  return withMutationReceipt(ownerId, input.operationId, "note.create", async (session) => {
    const now = new Date();
    const item: NoteDocument = { _id: new ObjectId(), ownerId, title: input.title, body: input.body,
      searchText: normalizeSearch(`${input.title} ${input.body}`), journalDate: input.journalDate,
      tags: [...new Set(input.tags)], contentVersion: 1, createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 };
    await noteCollection().insertOne(item, { session });
    return noteDto(item);
  });
}
export async function updateNote(ownerId: string, id: string, raw: unknown) {
  const input = updateNoteSchema.parse(raw);
  if (!ObjectId.isValid(id)) throw new Error("NOTE_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "note.update", async (session) => {
    const previous = await noteCollection().findOne({ _id: new ObjectId(id), ownerId, deletedAt: { $exists: false } }, { session });
    if (!previous) throw new Error("NOTE_NOT_FOUND");
    if (previous.version !== input.expectedVersion) throw new Error("VERSION_CONFLICT");
    const title = input.title ?? previous.title;
    const body = input.body ?? previous.body;
    const now = new Date();
    const item = await noteCollection().findOneAndUpdate({ _id: previous._id, ownerId, version: previous.version },
      { $set: { title, body, searchText: normalizeSearch(`${title} ${body}`),
        journalDate: input.journalDate === undefined ? previous.journalDate : input.journalDate,
        tags: input.tags === undefined ? previous.tags : [...new Set(input.tags)], updatedAt: now },
      $inc: { version: 1, contentVersion: 1 } }, { session, returnDocument: "after" });
    if (!item) throw new Error("VERSION_CONFLICT");
    return noteDto(item);
  });
}
export async function deleteNote(ownerId: string, id: string, expectedVersion: number, operationId: string) {
  if (!ObjectId.isValid(id)) throw new Error("NOTE_NOT_FOUND");
  return withMutationReceipt(ownerId, operationId, "note.delete", async (session) => {
    const now = new Date(); const _id = new ObjectId(id);
    const item = await noteCollection().findOneAndUpdate({ _id, ownerId, version: expectedVersion,
      deletedAt: { $exists: false } }, { $set: { deletedAt: now, updatedAt: now }, $inc: { version: 1 } }, { session, returnDocument: "after" });
    if (!item) throw new Error("VERSION_CONFLICT");
    await getDb().collection("entityLinks").updateMany({ ownerId, deletedAt: { $exists: false },
      $or: [{ sourceType: "note", sourceId: _id }, { targetType: "note", targetId: _id }] },
    { $set: { deletedAt: now, updatedAt: now }, $inc: { version: 1 } }, { session });
    return { deleted: true, id };
  });
}
