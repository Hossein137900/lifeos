import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/src/core/db/client";
import { withMutationReceipt } from "@/src/core/db/mutation";
import { normalizeSearch } from "@/src/core/search/normalize";

export type BookmarkDocument = { _id: ObjectId; ownerId: string; url: string; title: string; description: string;
  searchText: string; tags: string[]; favorite: boolean; readStatus: "unread" | "reading" | "read";
  createdAt: Date; updatedAt: Date; version: number; schemaVersion: number; deletedAt?: Date };
const safeUrl = z.url().max(2048).refine((value) => {
  const parsed = new URL(value);
  return ["http:", "https:"].includes(parsed.protocol) && !parsed.username && !parsed.password;
}, "Only http(s) links without credentials are allowed");
const fields = z.object({ url: safeUrl, title: z.string().trim().min(1).max(200), description: z.string().max(2000).default(""),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]), favorite: z.boolean().default(false),
  readStatus: z.enum(["unread", "reading", "read"]).default("unread") });
export const createBookmarkSchema = fields.extend({ operationId: z.uuid() });
export const updateBookmarkSchema = fields.partial().extend({ expectedVersion: z.int().positive(), operationId: z.uuid() });
export const bookmarkCollection = () => getDb().collection<BookmarkDocument>("bookmarks");
export function bookmarkDto(item: BookmarkDocument) {
  return { id: item._id.toHexString(), url: item.url, title: item.title, description: item.description,
    tags: item.tags, favorite: item.favorite, readStatus: item.readStatus, version: item.version,
    updatedAt: item.updatedAt.toISOString() };
}
export async function createBookmark(ownerId: string, raw: unknown) {
  const input = createBookmarkSchema.parse(raw);
  return withMutationReceipt(ownerId, input.operationId, "bookmark.create", async (session) => {
    const now = new Date();
    const item: BookmarkDocument = { _id: new ObjectId(), ownerId, url: input.url, title: input.title, description: input.description,
      favorite: input.favorite, readStatus: input.readStatus, searchText: normalizeSearch(`${input.title} ${input.description} ${input.url}`),
      tags: [...new Set(input.tags)], createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 };
    await bookmarkCollection().insertOne(item, { session });
    return bookmarkDto(item);
  });
}
export async function updateBookmark(ownerId: string, id: string, raw: unknown) {
  const input = updateBookmarkSchema.parse(raw);
  if (!ObjectId.isValid(id)) throw new Error("BOOKMARK_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "bookmark.update", async (session) => {
    const previous = await bookmarkCollection().findOne({ _id: new ObjectId(id), ownerId, version: input.expectedVersion,
      deletedAt: { $exists: false } }, { session });
    if (!previous) throw new Error("BOOKMARK_NOT_FOUND_OR_CONFLICT");
    const title = input.title ?? previous.title;
    const description = input.description ?? previous.description;
    const url = input.url ?? previous.url;
    const item = await bookmarkCollection().findOneAndUpdate({ _id: previous._id, ownerId, version: previous.version },
      { $set: { title, description, url, searchText: normalizeSearch(`${title} ${description} ${url}`),
        tags: input.tags ?? previous.tags, favorite: input.favorite ?? previous.favorite,
        readStatus: input.readStatus ?? previous.readStatus, updatedAt: new Date() }, $inc: { version: 1 } }, { session, returnDocument: "after" });
    if (!item) throw new Error("BOOKMARK_NOT_FOUND_OR_CONFLICT");
    return bookmarkDto(item);
  });
}
export async function deleteBookmark(ownerId: string, id: string, expectedVersion: number, operationId: string) {
  if (!ObjectId.isValid(id)) throw new Error("BOOKMARK_NOT_FOUND");
  return withMutationReceipt(ownerId, operationId, "bookmark.delete", async (session) => {
    const now = new Date(); const _id = new ObjectId(id);
    const result = await bookmarkCollection().updateOne({ _id, ownerId, version: expectedVersion, deletedAt: { $exists: false } },
      { $set: { deletedAt: now, updatedAt: now }, $inc: { version: 1 } }, { session });
    if (!result.modifiedCount) throw new Error("BOOKMARK_NOT_FOUND_OR_CONFLICT");
    await getDb().collection("entityLinks").updateMany({ ownerId, deletedAt: { $exists: false },
      $or: [{ sourceType: "bookmark", sourceId: _id }, { targetType: "bookmark", targetId: _id }] },
    { $set: { deletedAt: now, updatedAt: now }, $inc: { version: 1 } }, { session });
    return { deleted: true, id };
  });
}
