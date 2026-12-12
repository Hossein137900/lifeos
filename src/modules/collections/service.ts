import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/src/core/db/client";
import { withMutationReceipt } from "@/src/core/db/mutation";
import { normalizeSearch } from "@/src/core/search/normalize";
import { parseDecimal } from "@/src/core/finance/decimal";
import { validDateOnly } from "@/src/core/time/local-date";
import { fileCollection } from "@/src/modules/files/service";

const key = z.string().regex(/^[a-z][a-z0-9_]{0,31}$/);
export const fieldSchema = z.object({ key, label: z.string().trim().min(1).max(80),
  type: z.enum(["text", "number", "date", "select", "status", "file"]),
  required: z.boolean(), options: z.array(z.string().trim().min(1).max(80)).max(30).default([]),
  retired: z.boolean().default(false) });
export type Field = z.infer<typeof fieldSchema>;
const fieldsSchema = z.array(fieldSchema).max(20).refine((fields) =>
  new Set(fields.map((field) => field.key)).size === fields.length, "DUPLICATE_FIELD");
export const collectionSchema = z.object({ name: z.string().trim().min(2).max(100),
  fields: fieldsSchema, operationId: z.uuid() });
export const schemaChangeSchema = z.object({ fields: fieldsSchema, expectedVersion: z.int().positive(),
  operationId: z.uuid() });
export const recordSchema = z.object({ title: z.string().trim().min(1).max(160),
  values: z.record(key, z.unknown()), operationId: z.uuid() });
export const recordUpdateSchema = recordSchema.extend({ expectedVersion: z.int().positive() });
export type RecordFieldFilter = { field: string; value: string };
type Collection = { _id: ObjectId; ownerId: string; name: string; fields: Field[];
  schemaVersion: number; version: number; createdAt: Date; updatedAt: Date; deletedAt?: Date };
type RecordDoc = { _id: ObjectId; ownerId: string; collectionId: ObjectId; title: string;
  titleNormalized: string; searchText: string; values: Record<string, string | null>;
  schemaVersion: number; version: number; createdAt: Date; updatedAt: Date; deletedAt?: Date };
const collections = () => getDb().collection<Collection>("customCollections");
const records = () => getDb().collection<RecordDoc>("customRecords");
const collectionDto = (item: Collection) => ({ id: item._id.toHexString(), name: item.name,
  fields: item.fields, schemaVersion: item.schemaVersion, version: item.version });
const recordDto = (item: RecordDoc) => ({ id: item._id.toHexString(), collectionId: item.collectionId.toHexString(),
  title: item.title, values: item.values, schemaVersion: item.schemaVersion, version: item.version });
export async function listCollections(ownerId: string) {
  return (await collections().find({ ownerId, deletedAt: { $exists: false } }).sort({ updatedAt: -1 }).limit(50).toArray())
    .map(collectionDto);
}
export async function getCollection(ownerId: string, collectionId: string) {
  if (!ObjectId.isValid(collectionId)) return null;
  const found = await collections().findOne({ _id: new ObjectId(collectionId), ownerId,
    deletedAt: { $exists: false } });
  return found && collectionDto(found);
}
export async function createCollection(ownerId: string, raw: unknown) {
  const input = collectionSchema.parse(raw);
  return withMutationReceipt(ownerId, input.operationId, "collection.create", async (session) => {
    const now = new Date();
    const item: Collection = { _id: new ObjectId(), ownerId, name: input.name, fields: input.fields,
      schemaVersion: 1, version: 1, createdAt: now, updatedAt: now };
    await collections().insertOne(item, { session });
    return collectionDto(item);
  });
}
function mergedFields(current: Field[], proposed: Field[]) {
  const previous = new Map(current.map((field) => [field.key, field]));
  for (const field of proposed) {
    const old = previous.get(field.key);
    if (old && old.type !== field.type) throw new Error("FIELD_TYPE_IMMUTABLE");
  }
  return [...proposed, ...current.filter((field) => !proposed.some((next) => next.key === field.key))
    .map((field) => ({ ...field, retired: true }))];
}
export async function previewSchemaChange(ownerId: string, collectionId: string, raw: unknown) {
  const input = schemaChangeSchema.parse(raw);
  if (!ObjectId.isValid(collectionId)) throw new Error("COLLECTION_NOT_FOUND");
  const current = await collections().findOne({ _id: new ObjectId(collectionId), ownerId,
    deletedAt: { $exists: false } });
  if (!current) throw new Error("COLLECTION_NOT_FOUND");
  if (current.version !== input.expectedVersion) throw new Error("VERSION_CONFLICT");
  const fields = mergedFields(current.fields, input.fields);
  const retired = fields.filter((field) => field.retired && !current.fields.find((old) => old.key === field.key)?.retired)
    .map((field) => field.key);
  const affected = retired.length ? await records().countDocuments({ ownerId, collectionId: current._id,
    deletedAt: { $exists: false }, $or: retired.map((key) => ({ [`values.${key}`]: { $exists: true } })) }) : 0;
  return { fields, retired, affectedRecords: affected,
    added: fields.filter((field) => !current.fields.some((old) => old.key === field.key)).map((field) => field.key) };
}
export async function changeSchema(ownerId: string, collectionId: string, raw: unknown) {
  const input = schemaChangeSchema.parse(raw);
  if (!ObjectId.isValid(collectionId)) throw new Error("COLLECTION_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "collection.schema", async (session) => {
    const current = await collections().findOne({ _id: new ObjectId(collectionId), ownerId,
      version: input.expectedVersion, deletedAt: { $exists: false } }, { session });
    if (!current) throw new Error("COLLECTION_NOT_FOUND_OR_CONFLICT");
    const fields = mergedFields(current.fields, input.fields);
    const saved = await collections().findOneAndUpdate({ _id: current._id, ownerId, version: current.version },
      { $set: { fields, updatedAt: new Date() }, $inc: { version: 1, schemaVersion: 1 } },
      { session, returnDocument: "after" });
    if (!saved) throw new Error("VERSION_CONFLICT");
    return collectionDto(saved);
  });
}
async function validateValues(ownerId: string, fields: Field[], input: Record<string, unknown>,
  existing: Record<string, string | null> = {}) {
  const allowed = new Map(fields.map((field) => [field.key, field]));
  if (Object.keys(input).some((key) => !allowed.has(key) || allowed.get(key)?.retired)) throw new Error("UNKNOWN_FIELD");
  const values = { ...existing };
  for (const field of fields) {
    if (field.retired) continue;
    const raw = input[field.key];
    if (raw === undefined) {
      if (field.required && !values[field.key]) throw new Error(`REQUIRED_FIELD:${field.key}`);
      continue;
    }
    if (raw === null || raw === "") { if (field.required) throw new Error(`REQUIRED_FIELD:${field.key}`);
      values[field.key] = null; continue; }
    if (typeof raw !== "string" || raw.length > 2000) throw new Error(`INVALID_FIELD:${field.key}`);
    if (field.type === "number") {
      const value = parseDecimal(raw);
      if (!value.isFinite()) throw new Error(`INVALID_FIELD:${field.key}`);
      values[field.key] = value.toString();
    } else if (field.type === "date") {
      if (!validDateOnly(raw)) throw new Error(`INVALID_FIELD:${field.key}`);
      values[field.key] = raw;
    } else if (field.type === "select" || field.type === "status") {
      if (!field.options.includes(raw)) throw new Error(`INVALID_FIELD:${field.key}`);
      values[field.key] = raw;
    } else if (field.type === "file") {
      if (!ObjectId.isValid(raw) || !await fileCollection().findOne({ _id: new ObjectId(raw), ownerId,
        uploadStatus: "ready", deletedAt: { $exists: false } })) throw new Error("FILE_NOT_FOUND");
      values[field.key] = raw;
    } else values[field.key] = raw.trim();
  }
  return values;
}
export async function listRecords(ownerId: string, collectionId: string, query = "", cursor?: string,
  fieldFilter?: RecordFieldFilter) {
  const collection = await getCollection(ownerId, collectionId);
  if (!collection) return null;
  const filter: Record<string, unknown> = { ownerId, collectionId: new ObjectId(collectionId),
    deletedAt: { $exists: false } };
  const normalized = normalizeSearch(query).slice(0, 100);
  if (normalized) filter.searchText = { $regex: normalized.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") };
  if (fieldFilter) {
    const field = collection.fields.find((item) => item.key === fieldFilter.field && !item.retired);
    const raw = fieldFilter.value.trim();
    if (!field || !raw || raw.length > 100) throw new Error("INVALID_FILTER");
    const path = `values.${field.key}`;
    if (field.type === "text") filter[path] = { $regex: raw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
    else if (field.type === "number") {
      try { filter[path] = parseDecimal(raw).toString(); }
      catch { throw new Error("INVALID_FILTER"); }
    } else if (field.type === "date") {
      if (!validDateOnly(raw)) throw new Error("INVALID_FILTER");
      filter[path] = raw;
    } else if (field.type === "file") {
      if (!ObjectId.isValid(raw)) throw new Error("INVALID_FILTER");
      filter[path] = raw;
    } else {
      if (!field.options.includes(raw)) throw new Error("INVALID_FILTER");
      filter[path] = raw;
    }
  }
  if (cursor) {
    if (!ObjectId.isValid(cursor)) throw new Error("INVALID_CURSOR");
    filter._id = { $lt: new ObjectId(cursor) };
  }
  const items = await records().find(filter).sort({ _id: -1 }).limit(51).toArray();
  return { items: items.slice(0, 50).map(recordDto), nextCursor: items.length > 50 ? items[49]._id.toHexString() : null };
}
export async function getRecord(ownerId: string, recordId: string) {
  if (!ObjectId.isValid(recordId)) return null;
  const item = await records().findOne({ _id: new ObjectId(recordId), ownerId, deletedAt: { $exists: false } });
  return item && recordDto(item);
}
export async function createRecord(ownerId: string, collectionId: string, raw: unknown) {
  const input = recordSchema.parse(raw);
  if (!ObjectId.isValid(collectionId)) throw new Error("COLLECTION_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "record.create", async (session) => {
    const collection = await collections().findOne({ _id: new ObjectId(collectionId), ownerId,
      deletedAt: { $exists: false } }, { session });
    if (!collection) throw new Error("COLLECTION_NOT_FOUND");
    const values = await validateValues(ownerId, collection.fields, input.values);
    const now = new Date();
    const item: RecordDoc = { _id: new ObjectId(), ownerId, collectionId: collection._id,
      title: input.title, titleNormalized: normalizeSearch(input.title),
      searchText: normalizeSearch([input.title, ...Object.values(values)].join(" ")),
      values, schemaVersion: collection.schemaVersion, version: 1, createdAt: now, updatedAt: now };
    await records().insertOne(item, { session });
    return recordDto(item);
  });
}
export async function updateRecord(ownerId: string, recordId: string, raw: unknown) {
  const input = recordUpdateSchema.parse(raw);
  if (!ObjectId.isValid(recordId)) throw new Error("RECORD_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "record.update", async (session) => {
    const item = await records().findOne({ _id: new ObjectId(recordId), ownerId,
      version: input.expectedVersion, deletedAt: { $exists: false } }, { session });
    if (!item) throw new Error("RECORD_NOT_FOUND_OR_CONFLICT");
    const collection = await collections().findOne({ _id: item.collectionId, ownerId,
      deletedAt: { $exists: false } }, { session });
    if (!collection) throw new Error("COLLECTION_NOT_FOUND");
    const values = await validateValues(ownerId, collection.fields, input.values, item.values);
    const saved = await records().findOneAndUpdate({ _id: item._id, ownerId, version: item.version },
      { $set: { title: input.title, titleNormalized: normalizeSearch(input.title),
        searchText: normalizeSearch([input.title, ...Object.values(values)].join(" ")),
        values, schemaVersion: collection.schemaVersion, updatedAt: new Date() }, $inc: { version: 1 } },
      { session, returnDocument: "after" });
    if (!saved) throw new Error("VERSION_CONFLICT");
    return recordDto(saved);
  });
}
