import { createHash, randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { BSON, ObjectId, type Document } from "mongodb";
import { getDb, getMongoClient } from "@/src/core/db/client";
import { detectMime, MAX_FILE_BYTES, OWNER_QUOTA_BYTES } from "@/src/modules/files/service";
import { storageAdapter } from "@/src/core/storage/adapter";
import { csvCollections } from "./portability-list";

export const MAX_BACKUP_BYTES = 285 * 1024 * 1024;
export const portableCollections = [
  "goals", "tasks", "taskRecurrences", "projects", "entityLinks", "notes", "bookmarks", "inboxItems",
  "habits", "habitEntries", "routines", "routineEntries", "focusSessions", "calendarEvents",
  "recurrenceSeries", "occurrences", "reminders", "notifications", "notificationPreferences",
  "automationRules", "goalProgress", "financialAccounts", "financialTransactions", "budgets",
  "obligations", "paymentOccurrences", "payments", "paymentCorrections", "trades", "tradeCorrections", "instruments", "holdings",
  "marketWatchlists", "priceAlerts", "savedLocations", "weatherPreferences", "books", "annotations", "readingSessions",
  "readingSessionCorrections",
  "audioTracks", "playlists", "playbackProgress", "shoppingLists", "shoppingItems", "shoppingCorrections", "customCollections",
  "customRecords", "apiWidgets", "themes", "modes", "modeSchedules", "dashboardLayouts", "userPreferences", "fileAssets",
] as const;
export type PortableCollection = typeof portableCollections[number];
export { csvCollections };

type PortableDoc = Document & { _id: ObjectId; ownerId: string };
type FilePayload = { id: string; contentBase64: string; checksum: string; mime: string; size: number };
type Backup = { format: "lifeos-backup"; version: 1; createdAt: Date;
  collections: Record<PortableCollection, PortableDoc[]>; files: FilePayload[] };
const blockedField = /^(password|secret|apiKey|accessToken|refreshToken|credential|privateKey|authorization)$/i;

function safeDocument(value: unknown, depth = 0): unknown {
  if (depth > 24) throw new Error("BACKUP_TOO_DEEP");
  if (Array.isArray(value)) return value.map((item) => safeDocument(item, depth + 1));
  if (!value || typeof value !== "object" || value instanceof Date || value instanceof ObjectId ||
      value instanceof BSON.Decimal128 || Buffer.isBuffer(value)) return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !blockedField.test(key))
    .map(([key, part]) => [key, safeDocument(part, depth + 1)]));
}

async function fileBytes(ownerId: string, key: string, size: number): Promise<Buffer> {
  if (size < 0 || size > MAX_FILE_BYTES) throw new Error("FILE_SIZE_INVALID");
  const stream = await storageAdapter().get(ownerId, key);
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of stream) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += bytes.length;
    if (total > MAX_FILE_BYTES || total > size) throw new Error("FILE_SIZE_MISMATCH");
    chunks.push(bytes);
  }
  if (total !== size) throw new Error("FILE_SIZE_MISMATCH");
  return Buffer.concat(chunks);
}

export async function exportBackup(ownerId: string): Promise<string> {
  const collections = {} as Backup["collections"];
  for (const name of portableCollections) {
    const docs = await getDb().collection<PortableDoc>(name).find({ ownerId }).toArray();
    collections[name] = (name === "fileAssets"
      ? docs.filter((doc) => doc.uploadStatus === "ready" && !doc.deletedAt) : docs)
      .map((doc) => safeDocument(doc) as PortableDoc);
  }
  const files: FilePayload[] = [];
  let total = 0;
  for (const doc of collections.fileAssets) {
    if (!doc.storageKey || typeof doc.storageKey !== "string" || typeof doc.size !== "number")
      throw new Error("FILE_METADATA_INVALID");
    total += doc.size;
    if (total > OWNER_QUOTA_BYTES) throw new Error("FILE_QUOTA_EXCEEDED");
    const bytes = await fileBytes(ownerId, doc.storageKey, doc.size);
    const checksum = createHash("sha256").update(bytes).digest("hex");
    if (checksum !== doc.checksum) throw new Error("FILE_CHECKSUM_MISMATCH");
    files.push({ id: doc._id.toHexString(), contentBase64: bytes.toString("base64"),
      checksum, mime: String(doc.mime), size: bytes.length });
  }
  const json = BSON.EJSON.stringify({ format: "lifeos-backup", version: 1, createdAt: new Date(),
    collections, files } satisfies Backup, { relaxed: true });
  if (Buffer.byteLength(json) > MAX_BACKUP_BYTES) throw new Error("BACKUP_TOO_LARGE");
  return json;
}

function parseBackup(raw: string): Backup {
  if (Buffer.byteLength(raw) > MAX_BACKUP_BYTES) throw new Error("BACKUP_TOO_LARGE");
  let parsed: unknown;
  try { parsed = BSON.EJSON.parse(raw, { relaxed: true }); }
  catch { throw new Error("BACKUP_INVALID_JSON"); }
  if (!parsed || typeof parsed !== "object") throw new Error("BACKUP_INVALID_FORMAT");
  const data = parsed as Partial<Backup>;
  if (data.format !== "lifeos-backup" || data.version !== 1 ||
      !data.collections || typeof data.collections !== "object" || !Array.isArray(data.files))
    throw new Error("BACKUP_INVALID_FORMAT");
  if (Object.keys(data.collections).some((name) => !portableCollections.includes(name as PortableCollection)))
    throw new Error("BACKUP_UNKNOWN_COLLECTION");
  // Backups created before purchase corrections existed remain restorable.
  const incoming = data.collections as Partial<Record<PortableCollection, PortableDoc[]>>;
  if (incoming.shoppingCorrections === undefined) incoming.shoppingCorrections = [];
  if (incoming.tradeCorrections === undefined) incoming.tradeCorrections = [];
  if (incoming.paymentCorrections === undefined) incoming.paymentCorrections = [];
  if (incoming.modeSchedules === undefined) incoming.modeSchedules = [];
  if (incoming.weatherPreferences === undefined) incoming.weatherPreferences = [];
  if (incoming.readingSessionCorrections === undefined) incoming.readingSessionCorrections = [];
  let count = 0;
  const ids = new Set<string>();
  for (const name of portableCollections) {
    const docs = data.collections[name];
    if (!Array.isArray(docs)) throw new Error("BACKUP_MISSING_COLLECTION");
    count += docs.length;
    if (count > 100000) throw new Error("BACKUP_TOO_MANY_DOCUMENTS");
    for (const doc of docs) {
      if (!doc || typeof doc !== "object" || !(doc._id instanceof ObjectId) || typeof doc.ownerId !== "string")
        throw new Error("BACKUP_INVALID_DOCUMENT");
      const id = doc._id.toHexString();
      if (ids.has(id)) throw new Error("BACKUP_DUPLICATE_ID");
      ids.add(id);
      validateKeys(doc);
    }
  }
  if (data.files.length !== data.collections.fileAssets.length) throw new Error("BACKUP_FILE_COUNT_MISMATCH");
  const fileIds = new Set<string>();
  const fileMetadata = new Map(data.collections.fileAssets.map((item) => [item._id.toHexString(), item]));
  let total = 0;
  for (const file of data.files) {
    if (!file || typeof file.id !== "string" || typeof file.contentBase64 !== "string" ||
        !/^[a-f0-9]{64}$/.test(file.checksum) || !Number.isSafeInteger(file.size) ||
        file.size < 1 || file.size > MAX_FILE_BYTES || fileIds.has(file.id) || !fileMetadata.has(file.id))
      throw new Error("BACKUP_INVALID_FILE");
    fileIds.add(file.id);
    total += file.size;
    if (total > OWNER_QUOTA_BYTES) throw new Error("FILE_QUOTA_EXCEEDED");
    if (file.contentBase64.length > Math.ceil(file.size / 3) * 4 + 8) throw new Error("BACKUP_INVALID_FILE");
    const bytes = Buffer.from(file.contentBase64, "base64");
    const meta = fileMetadata.get(file.id)!;
    if (bytes.length !== file.size || meta.size !== file.size || meta.checksum !== file.checksum ||
        meta.mime !== file.mime || createHash("sha256").update(bytes).digest("hex") !== file.checksum ||
        detectMime(bytes) !== file.mime) throw new Error("BACKUP_FILE_CHECK_FAILED");
  }
  return data as Backup;
}

function validateKeys(value: unknown, depth = 0): void {
  if (depth > 24) throw new Error("BACKUP_TOO_DEEP");
  if (Array.isArray(value)) { value.forEach((item) => validateKeys(item, depth + 1)); return; }
  if (!value || typeof value !== "object" || value instanceof Date || value instanceof ObjectId ||
      value instanceof BSON.Decimal128 || Buffer.isBuffer(value)) return;
  for (const [key, part] of Object.entries(value)) {
    if (key.startsWith("$") || key.includes(".") || ["__proto__", "prototype", "constructor"].includes(key) ||
        blockedField.test(key)) throw new Error("BACKUP_UNSAFE_FIELD");
    validateKeys(part, depth + 1);
  }
}

async function targetIsEmpty(ownerId: string): Promise<boolean> {
  for (const name of portableCollections) {
    if (name !== "userPreferences" && await getDb().collection(name).countDocuments({ ownerId }, { limit: 1 }))
      return false;
  }
  return true;
}

export async function previewBackup(ownerId: string, raw: string) {
  const data = parseBackup(raw);
  const counts = Object.fromEntries(portableCollections.map((name) => [name, data.collections[name].length]));
  return { version: data.version, createdAt: data.createdAt, counts, fileCount: data.files.length,
    fileBytes: data.files.reduce((sum, file) => sum + file.size, 0), canRestore: await targetIsEmpty(ownerId),
    reconnectIntegrations: true };
}

function mapValue(value: unknown, ids: Map<string, ObjectId>, ownerId: string, key = ""): unknown {
  if (value instanceof ObjectId) return ids.get(value.toHexString()) ?? value;
  if (Array.isArray(value)) return value.map((part) => mapValue(part, ids, ownerId));
  if (typeof value === "string") {
    if (key === "ownerId") return ownerId;
    if (ids.has(value)) return ids.get(value)!.toHexString();
    if (/Ref$|Reference$/.test(key)) {
      return value.replace(/[a-f0-9]{24}/gi, (part) => ids.get(part.toLowerCase())?.toHexString() ?? part);
    }
    return value;
  }
  if (!value || typeof value !== "object" || value instanceof Date || value instanceof BSON.Decimal128 ||
      Buffer.isBuffer(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([field, part]) =>
    [field, mapValue(part, ids, ownerId, field)]));
}

export async function restoreBackup(ownerId: string, raw: string) {
  const data = parseBackup(raw);
  if (!await targetIsEmpty(ownerId)) throw new Error("RESTORE_REQUIRES_EMPTY_ACCOUNT");
  const lock = getDb().collection<{ _id: ObjectId; ownerId: string; createdAt: Date }>("accountRestoreLocks");
  try { await lock.insertOne({ _id: new ObjectId(), ownerId, createdAt: new Date() }); }
  catch { throw new Error("RESTORE_ALREADY_RUNNING"); }
  const ids = new Map<string, ObjectId>();
  for (const name of portableCollections) for (const doc of data.collections[name]) ids.set(doc._id.toHexString(), new ObjectId());
  const storageKeys: string[] = [];
  const fileKeys = new Map<string, string>();
  try {
    if (!await targetIsEmpty(ownerId)) throw new Error("RESTORE_REQUIRES_EMPTY_ACCOUNT");
    for (const file of data.files) {
      const key = randomUUID().replaceAll("-", "");
      storageKeys.push(key);
      await storageAdapter().put(ownerId, key, Readable.from(Buffer.from(file.contentBase64, "base64")), file.mime);
      fileKeys.set(file.id, key);
    }
    const session = getMongoClient().startSession();
    try {
      await session.withTransaction(async () => {
        if (!await targetIsEmpty(ownerId)) throw new Error("RESTORE_REQUIRES_EMPTY_ACCOUNT");
        for (const name of portableCollections) {
          const docs = data.collections[name].map((doc) => {
            const mapped = mapValue(doc, ids, ownerId) as PortableDoc;
            if (name === "fileAssets") mapped.storageKey = fileKeys.get(doc._id.toHexString());
            if (name === "reminders") { mapped.leaseUntil = null; if (mapped.status === "leased") mapped.status = "pending"; }
            return mapped;
          });
          if (name === "userPreferences") {
            await getDb().collection(name).deleteMany({ ownerId }, { session });
          }
          if (docs.length) await getDb().collection(name).insertMany(docs, { session });
        }
        if (data.files.length) await getDb().collection("fileQuota").updateOne({ ownerId },
          { $set: { usedBytes: data.files.reduce((sum, file) => sum + file.size, 0), updatedAt: new Date() } },
          { upsert: true, session });
      });
    } finally { await session.endSession(); }
    return { restored: true, counts: Object.fromEntries(portableCollections.map((name) => [name, data.collections[name].length])),
      fileCount: data.files.length, reconnectIntegrations: true };
  } catch (error) {
    for (const key of storageKeys) await storageAdapter().delete(ownerId, key).catch(() => undefined);
    throw error;
  } finally { await lock.deleteOne({ ownerId }); }
}

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? "" : value instanceof ObjectId ? value.toHexString() :
    value instanceof Date ? value.toISOString() : value instanceof BSON.Decimal128 ? value.toString() :
    typeof value === "object" ? JSON.stringify(value) : String(value);
  if (/^\s*[=+@-]/.test(text) && !/^-?\d+(?:\.\d+)?$/.test(text.trim())) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}
export async function exportCsv(ownerId: string, name: string) {
  if (!csvCollections.includes(name as typeof csvCollections[number])) throw new Error("CSV_COLLECTION_INVALID");
  const docs = await getDb().collection(name).find({ ownerId }).sort({ createdAt: 1, _id: 1 }).limit(100000).toArray();
  const keys = [...new Set(docs.flatMap((doc) => Object.keys(doc).filter((key) => key !== "ownerId")))];
  return [keys.map(csvCell).join(","), ...docs.map((doc) => keys.map((key) => csvCell(doc[key])).join(","))].join("\r\n");
}
