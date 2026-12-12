import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb, getMongoClient } from "@/src/core/db/client";
import { storageAdapter } from "@/src/core/storage/adapter";
import { withMutationReceipt } from "@/src/core/db/mutation";
import { normalizeSearch } from "@/src/core/search/normalize";

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const OWNER_QUOTA_BYTES = 200 * 1024 * 1024;
const id = z.string().regex(/^[0-9a-f]{24}$/i);
const uploadMeta = z.object({ operationId: z.uuid(), filename: z.string().trim().min(1).max(160),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]) });
export const fileUpdateSchema = z.object({ filename: z.string().trim().min(1).max(160).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(), expectedVersion: z.int().positive(), operationId: z.uuid() });
export type FileAsset = { _id: ObjectId; ownerId: string; storageKey: string; filename: string; mime: string;
  size: number; checksum: string; uploadStatus: "pending" | "ready" | "failed"; quotaBytes: number;
  tags: string[]; searchText: string; createdAt: Date; updatedAt: Date; version: number; schemaVersion: number; deletedAt?: Date };
type Quota = { ownerId: string; usedBytes: number; updatedAt: Date };
export const fileCollection = () => getDb().collection<FileAsset>("fileAssets");
export const fileDto = (item: FileAsset) => ({ id: item._id.toHexString(), filename: item.filename,
  mime: item.mime, size: item.size, status: item.uploadStatus, tags: item.tags,
  createdAt: item.createdAt.toISOString(), version: item.version });

export function detectMime(buffer: Buffer): string | null {
  if (buffer.subarray(0, 5).toString("ascii") === "%PDF-") return "application/pdf";
  if (buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer.subarray(0, 3).toString("ascii") === "ID3" || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0)) return "audio/mpeg";
  if (buffer.subarray(0, 4).toString("ascii") === "OggS") return "audio/ogg";
  if (buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])) &&
      buffer.subarray(0, Math.min(buffer.length, 256)).includes(Buffer.from("webm"))) return "audio/webm";
  if (buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WAVE") return "audio/wav";
  if (buffer.subarray(4, 8).toString("ascii") === "ftyp") return "audio/mp4";
  try { if (!buffer.includes(0) && new TextDecoder("utf-8", { fatal: true }).decode(buffer).length)
    return "text/plain"; } catch { return null; }
  return null;
}
async function releaseQuota(ownerId: string, size: number) {
  await getDb().collection<Quota>("fileQuota").updateOne({ ownerId, usedBytes: { $gte: size } },
    { $inc: { usedBytes: -size }, $set: { updatedAt: new Date() } });
}
export async function uploadFile(ownerId: string, raw: unknown, buffer: Buffer) {
  const meta = uploadMeta.parse(raw);
  if (!buffer.length || buffer.length > MAX_FILE_BYTES) throw new Error("FILE_SIZE_INVALID");
  const mime = detectMime(buffer);
  if (!mime) throw new Error("UNSUPPORTED_FILE_TYPE");
  const checksum = createHash("sha256").update(buffer).digest("hex");
  const stored = await withMutationReceipt(ownerId, meta.operationId, "file.upload", async (session) => {
    const quota = getDb().collection<Quota>("fileQuota");
    const used = await quota.findOne({ ownerId }, { session });
    if ((used?.usedBytes ?? 0) + buffer.length > OWNER_QUOTA_BYTES) throw new Error("FILE_QUOTA_EXCEEDED");
    if (used) {
      const incremented = await quota.updateOne({ ownerId, usedBytes: used.usedBytes },
        { $inc: { usedBytes: buffer.length }, $set: { updatedAt: new Date() } }, { session });
      if (!incremented.modifiedCount) throw new Error("QUOTA_CONFLICT");
    } else await quota.insertOne({ ownerId, usedBytes: buffer.length, updatedAt: new Date() }, { session });
    const now = new Date();
    const item: FileAsset = { _id: new ObjectId(), ownerId, storageKey: crypto.randomUUID().replaceAll("-", ""),
      filename: meta.filename, mime, size: buffer.length, checksum, tags: meta.tags, uploadStatus: "pending",
      searchText: normalizeSearch([meta.filename, ...meta.tags].join(" ")),
      quotaBytes: buffer.length, createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 };
    await fileCollection().insertOne(item, { session });
    return { id: item._id.toHexString(), checksum };
  });
  if (stored.value.checksum !== checksum) throw new Error("OPERATION_PAYLOAD_CHANGED");
  const item = await fileCollection().findOne({ _id: new ObjectId(stored.value.id), ownerId });
  if (!item) throw new Error("FILE_NOT_FOUND");
  if (item.uploadStatus === "ready") return { value: fileDto(item), replayed: stored.replayed };
  if (item.uploadStatus !== "pending") throw new Error("UPLOAD_FAILED");
  try {
    await storageAdapter().put(ownerId, item.storageKey, Readable.from(buffer), mime);
    const ready = await fileCollection().findOneAndUpdate({ _id: item._id, ownerId, uploadStatus: "pending" },
      { $set: { uploadStatus: "ready", updatedAt: new Date() }, $inc: { version: 1 } }, { returnDocument: "after" });
    if (!ready) throw new Error("UPLOAD_STATE_CONFLICT");
    return { value: fileDto(ready), replayed: stored.replayed };
  } catch (error) {
    await fileCollection().updateOne({ _id: item._id, ownerId, uploadStatus: "pending" },
      { $set: { uploadStatus: "failed", updatedAt: new Date() }, $inc: { version: 1 } });
    await releaseQuota(ownerId, item.size);
    throw error;
  }
}
export async function updateFile(ownerId: string, idString: string, raw: unknown) {
  const input = fileUpdateSchema.parse(raw);
  if (!id.safeParse(idString).success) throw new Error("FILE_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "file.update", async (session) => {
    const previous = await fileCollection().findOne({ _id: new ObjectId(idString), ownerId,
      uploadStatus: "ready", deletedAt: { $exists: false } }, { session });
    if (!previous) throw new Error("FILE_NOT_FOUND");
    const item = await fileCollection().findOneAndUpdate({ _id: new ObjectId(idString), ownerId,
      version: input.expectedVersion, uploadStatus: "ready", deletedAt: { $exists: false } },
    { $set: { ...(input.filename ? { filename: input.filename } : {}), ...(input.tags ? { tags: input.tags } : {}),
      searchText: normalizeSearch([input.filename ?? previous.filename, ...(input.tags ?? previous.tags)].join(" ")),
      updatedAt: new Date() }, $inc: { version: 1 } }, { session, returnDocument: "after" });
    if (!item) throw new Error("FILE_NOT_FOUND_OR_CONFLICT");
    return fileDto(item);
  });
}
export async function deleteFile(ownerId: string, idString: string, expectedVersion: number, operationId: string) {
  if (!id.safeParse(idString).success) throw new Error("FILE_NOT_FOUND");
  return withMutationReceipt(ownerId, operationId, "file.delete", async (session) => {
    const item = await fileCollection().findOne({ _id: new ObjectId(idString), ownerId,
      version: expectedVersion, deletedAt: { $exists: false } }, { session });
    if (!item) throw new Error("FILE_NOT_FOUND_OR_CONFLICT");
    const linked = await getDb().collection("entityLinks").countDocuments({ ownerId, deletedAt: { $exists: false },
      $or: [{ sourceType: "file", sourceId: item._id }, { targetType: "file", targetId: item._id }] }, { session });
    const used = await getDb().collection("books").countDocuments({ ownerId, fileId: item._id, deletedAt: { $exists: false } }, { session });
    const tracks = await getDb().collection("audioTracks").countDocuments({ ownerId, fileId: item._id,
      deletedAt: { $exists: false } }, { session });
    const themes = await getDb().collection("themes").countDocuments({ ownerId, backgroundFileId: item._id,
      deletedAt: { $exists: false } }, { session });
    const receipts = await getDb().collection("shoppingItems").countDocuments({ ownerId,
      receiptFileId: item._id, deletedAt: { $exists: false } }, { session });
    const historicalReceipts = await getDb().collection("shoppingCorrections").countDocuments({ ownerId,
      priorReceiptFileId: item._id }, { session });
    const tradeReceipts = await getDb().collection("trades").countDocuments({ ownerId,
      receiptFileId: item._id }, { session });
    const historicalTradeReceipts = await getDb().collection("tradeCorrections").countDocuments({ ownerId,
      "before.receiptFileId": item._id }, { session });
    const paymentReceipts = await getDb().collection("payments").countDocuments({ ownerId,
      receiptFileId: item._id }, { session });
    const historicalPaymentReceipts = await getDb().collection("paymentCorrections").countDocuments({ ownerId,
      "before.receiptFileId": item._id }, { session });
    if (linked || used || tracks || themes || receipts || historicalReceipts || tradeReceipts ||
      historicalTradeReceipts || paymentReceipts || historicalPaymentReceipts)
      throw new Error("FILE_IN_USE");
    await fileCollection().updateOne({ _id: item._id, ownerId, version: expectedVersion },
      { $set: { deletedAt: new Date(), updatedAt: new Date() }, $inc: { version: 1 } }, { session });
    return { deleted: true, id: idString };
  });
}
export async function cleanupOneDeletedFile() {
  const item = await fileCollection().findOne({ $or: [{ deletedAt: { $exists: true } }, { uploadStatus: "failed" }],
    quotaBytes: { $gt: 0 } });
  if (!item) return false;
  try { await storageAdapter().delete(item.ownerId, item.storageKey); }
  catch (error) { if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) return false; }
  const session = getMongoClient().startSession();
  try { await session.withTransaction(async () => {
    const changed = await fileCollection().updateOne({ _id: item._id, quotaBytes: { $gt: 0 } },
      { $set: { quotaBytes: 0, updatedAt: new Date() }, $inc: { version: 1 } }, { session });
    if (changed.modifiedCount) await getDb().collection<Quota>("fileQuota").updateOne({ ownerId: item.ownerId },
      { $inc: { usedBytes: -item.size }, $set: { updatedAt: new Date() } }, { session });
  }); return true; } finally { await session.endSession(); }
}
