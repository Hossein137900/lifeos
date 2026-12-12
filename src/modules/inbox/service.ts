import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/src/core/db/client";
import { withMutationReceipt } from "@/src/core/db/mutation";
import { normalizeSearch } from "@/src/core/search/normalize";
import { taskCollection, type TaskDocument } from "@/src/modules/goals/repository";
import { noteCollection, type NoteDocument } from "@/src/modules/notes/service";
import { bookmarkCollection, createBookmarkSchema, type BookmarkDocument } from "@/src/modules/bookmarks/service";
import { addTransactionInSession, transactionSchema } from "@/src/modules/finance/service";

export type InboxDocument = { _id: ObjectId; ownerId: string; kind: "text" | "link" | "task" | "file" | "photo" | "audio" | "expense";
  content: string; attachmentId: ObjectId | null; draft: boolean; convertedTo: { type: string; id: ObjectId } | null;
  createdAt: Date; updatedAt: Date; version: number; schemaVersion: number; deletedAt?: Date };
export const captureSchema = z.object({ kind: z.enum(["text", "link", "task", "file", "photo", "audio", "expense"]),
  content: z.string().trim().min(1).max(4000), attachmentId: z.string().regex(/^[0-9a-f]{24}$/i).nullable().optional(),
  draft: z.boolean().default(false), operationId: z.uuid() });
export const convertSchema = z.object({ targetType: z.enum(["note", "bookmark", "task", "expense"]),
  title: z.string().trim().min(1).max(200), accountId: z.string().regex(/^[0-9a-f]{24}$/i).optional(),
  amount: z.string().trim().max(40).optional(), category: z.string().trim().max(80).optional(),
  expectedVersion: z.int().positive(), operationId: z.uuid() });
export const inboxCollection = () => getDb().collection<InboxDocument>("inboxItems");
export const inboxDto = (item: InboxDocument) => ({ id: item._id.toHexString(), kind: item.kind,
  content: item.content, draft: item.draft, attachmentId: item.attachmentId?.toHexString() ?? null,
  convertedTo: item.convertedTo ? { type: item.convertedTo.type, id: item.convertedTo.id.toHexString() } : null,
  version: item.version, createdAt: item.createdAt.toISOString() });

export async function captureInbox(ownerId: string, raw: unknown) {
  const input = captureSchema.parse(raw);
  if (["file", "photo", "audio"].includes(input.kind) && !input.attachmentId) throw new Error("ATTACHMENT_REQUIRED");
  return withMutationReceipt(ownerId, input.operationId, "inbox.capture", async (session) => {
    if (input.attachmentId && !await getDb().collection("fileAssets").findOne({ _id: new ObjectId(input.attachmentId), ownerId,
      uploadStatus: "ready", deletedAt: { $exists: false } }, { session })) throw new Error("ATTACHMENT_NOT_FOUND");
    const now = new Date();
    const item: InboxDocument = { _id: new ObjectId(), ownerId, kind: input.kind, content: input.content,
      attachmentId: input.attachmentId ? new ObjectId(input.attachmentId) : null, draft: input.draft,
      convertedTo: null, createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 };
    await inboxCollection().insertOne(item, { session });
    return inboxDto(item);
  });
}

export async function convertInbox(ownerId: string, id: string, raw: unknown) {
  const input = convertSchema.parse(raw);
  if (!ObjectId.isValid(id)) throw new Error("INBOX_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "inbox.convert", async (session) => {
    const inbox = await inboxCollection().findOne({ _id: new ObjectId(id), ownerId, deletedAt: { $exists: false } }, { session });
    if (!inbox) throw new Error("INBOX_NOT_FOUND");
    if (inbox.convertedTo) return { type: inbox.convertedTo.type, id: inbox.convertedTo.id.toHexString(), alreadyConverted: true };
    if (inbox.version !== input.expectedVersion) throw new Error("VERSION_CONFLICT");
    if (inbox.kind === "link" && input.targetType !== "bookmark") throw new Error("INVALID_CONVERSION");
    if (inbox.kind === "task" && input.targetType !== "task") throw new Error("INVALID_CONVERSION");
    if (inbox.kind === "text" && input.targetType !== "note") throw new Error("INVALID_CONVERSION");
    if (inbox.kind === "expense" && input.targetType !== "expense") throw new Error("INVALID_CONVERSION");
    if (!["text", "link", "task", "expense"].includes(inbox.kind)) throw new Error("CONVERSION_UNAVAILABLE");
    const now = new Date();
    let entityId = new ObjectId();
    if (input.targetType === "note") {
      const item: NoteDocument = { _id: entityId, ownerId, title: input.title, body: inbox.content,
        searchText: normalizeSearch(`${input.title} ${inbox.content}`), journalDate: null, tags: [], contentVersion: 1,
        createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 };
      await noteCollection().insertOne(item, { session });
    } else if (input.targetType === "bookmark") {
      const parsed = createBookmarkSchema.parse({ title: input.title, url: inbox.content, operationId: input.operationId });
      const item: BookmarkDocument = { _id: entityId, ownerId, url: parsed.url, title: parsed.title, description: "",
        searchText: normalizeSearch(`${parsed.title} ${parsed.url}`), tags: [], favorite: false, readStatus: "unread",
        createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 };
      await bookmarkCollection().insertOne(item, { session });
    } else if (input.targetType === "expense") {
      const transaction = transactionSchema.parse({ kind: "expense", accountId: input.accountId,
        amount: input.amount, category: input.category, destinationAccountId: null,
        occurredAt: now.toISOString(), sourceRef: `inbox:${inbox._id.toHexString()}`,
        operationId: input.operationId });
      const saved = await addTransactionInSession(ownerId, transaction, session);
      entityId = new ObjectId(saved.id);
    } else {
      const item: TaskDocument = { _id: entityId, ownerId, title: input.title, titleNormalized: normalizeSearch(input.title),
        goalId: null, projectId: null, parentId: null, recurrenceId: null, status: "open", priority: "normal",
        dueAt: null, dueDate: null, checklist: [], createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 };
      await taskCollection(getDb()).insertOne(item, { session });
    }
    await inboxCollection().updateOne({ _id: inbox._id, ownerId, version: inbox.version },
      { $set: { convertedTo: { type: input.targetType, id: entityId }, updatedAt: now }, $inc: { version: 1 } }, { session });
    if (inbox.attachmentId) await getDb().collection("entityLinks").insertOne({ _id: new ObjectId(), ownerId,
      sourceType: input.targetType, sourceId: entityId, targetType: "file", targetId: inbox.attachmentId,
      relationType: "attachment", createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 }, { session });
    return { type: input.targetType, id: entityId.toHexString(), alreadyConverted: false };
  });
}
