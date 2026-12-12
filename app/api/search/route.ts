import { ObjectId } from "mongodb";
import { getDb } from "@/src/core/db/client";
import { ownerFor, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { normalizeSearch } from "@/src/core/search/normalize";
import { dateMinusDays, validDateOnly } from "@/src/core/time/local-date";
import { resolveLocalDateTime } from "@/src/core/time/recurrence";
import { getPreferences } from "@/src/design/preferences";
import { goalCollection, goalDto, taskCollection, taskDto } from "@/src/modules/goals/repository";
import { noteCollection } from "@/src/modules/notes/service";
import { bookmarkCollection } from "@/src/modules/bookmarks/service";
import { fileCollection } from "@/src/modules/files/service";
import type { Field } from "@/src/modules/collections/service";

const types = ["all", "goal", "task", "note", "bookmark", "file", "record"] as const;
type SearchType = (typeof types)[number];
type Result = { type: Exclude<SearchType, "all">; id: string; title: string; preview: string; at: Date };
type RecordDoc = { _id: ObjectId; ownerId: string; title: string; searchText: string; updatedAt: Date;
  collectionId: ObjectId; values: Record<string, string | null>; deletedAt?: Date };
type CollectionDoc = { _id: ObjectId; ownerId: string; name: string; fields: Field[]; deletedAt?: Date };
const statuses = new Set(["open", "done", "unread", "reading", "read", "ready", "pending", "failed"]);

export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const params = new URL(request.url).searchParams;
  const query = normalizeSearch(params.get("q") || "").slice(0, 100);
  const type = params.get("type") || "all";
  if (!types.includes(type as SearchType)) return apiError("INVALID_TYPE", 400);
  const tag = params.get("tag")?.trim().slice(0, 40) || null;
  const status = params.get("status") || null;
  if (status && !statuses.has(status)) return apiError("INVALID_STATUS", 400);
  const from = params.get("from") || null;
  const through = params.get("through") || null;
  if ((from && !validDateOnly(from)) || (through && !validDateOnly(through)) || (from && through && from > through))
    return apiError("INVALID_DATE_RANGE", 400);
  const pageSize = params.has("limit") ? Number(params.get("limit")) : 20;
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 50) return apiError("INVALID_LIMIT", 400);
  if (query.length < 2) return privateJson({ items: [], goals: [], tasks: [], nextCursor: null, count: 0,
    scope: "Titles and text metadata only; file contents are not indexed." });
  let before: { at: Date; id: ObjectId } | undefined;
  const cursor = params.get("cursor");
  if (cursor) {
    try {
      const value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
      if (!ObjectId.isValid(value.id) || !Number.isFinite(Date.parse(value.at))) throw new Error();
      before = { at: new Date(value.at), id: new ObjectId(value.id) };
    } catch { return apiError("INVALID_CURSOR", 400); }
  }
  const timezone = (await getPreferences(ownerId)).timezone;
  const range = { ...(from ? { $gte: resolveLocalDateTime(from, "00:00", timezone).instant } : {}),
    ...(through ? { $lt: resolveLocalDateTime(dateMinusDays(through, -1), "00:00", timezone).instant } : {}) };
  const base = { ownerId, $text: { $search: query }, deletedAt: { $exists: false },
    ...(from || through ? { updatedAt: range } : {}) };
  const cursorFilter = before ? { $or: [{ updatedAt: { $lt: before.at } },
    { updatedAt: before.at, _id: { $lt: before.id } }] } : {};
  const withCursor = (filter: object) => ({ ...filter, ...cursorFilter });
  const wants = (kind: Exclude<SearchType, "all">) => type === "all" || type === kind;
  const permitted = (kind: Exclude<SearchType, "all">) => {
    if (tag && !["note", "bookmark", "file"].includes(kind)) return false;
    if (!status) return true;
    return kind === "task" ? ["open", "done"].includes(status)
      : kind === "bookmark" ? ["unread", "reading", "read"].includes(status)
        : kind === "file" ? ["ready", "pending", "failed"].includes(status) : false;
  };
  const includesType = (kind: Exclude<SearchType, "all">) => wants(kind) && permitted(kind);
  const taskFilter = { ...base, ...(status ? { status: status as "open" | "done" } : {}) };
  const noteFilter = { ...base, ...(tag ? { tags: tag } : {}) };
  const bookmarkFilter = { ...base, ...(tag ? { tags: tag } : {}),
    ...(status ? { readStatus: status as "unread" | "reading" | "read" } : {}) };
  const fileFilter = { ...base, ...(tag ? { tags: tag } : {}),
    ...(status ? { uploadStatus: status as "ready" | "pending" | "failed" } : {}) };
  const take = pageSize + 1;
  const db = getDb();
  const records = db.collection<RecordDoc>("customRecords");
  const activeCollections = includesType("record")
    ? await db.collection<CollectionDoc>("customCollections")
      .find({ ownerId, deletedAt: { $exists: false } }, { projection: { name: 1, fields: 1 } }).toArray()
    : [];
  const collectionById = new Map(activeCollections.map((item) => [item._id.toHexString(), item]));
  const recordFilter = { ...base, collectionId: { $in: activeCollections.map((item) => item._id) } };
  const [goals, tasks, notes, bookmarks, files, custom] = await Promise.all([
    includesType("goal") ? goalCollection(db).find(withCursor(base)).sort({ updatedAt: -1, _id: -1 }).limit(take).toArray() : [],
    includesType("task") ? taskCollection(db).find(withCursor(taskFilter)).sort({ updatedAt: -1, _id: -1 }).limit(take).toArray() : [],
    includesType("note") ? noteCollection().find(withCursor(noteFilter)).sort({ updatedAt: -1, _id: -1 }).limit(take).toArray() : [],
    includesType("bookmark") ? bookmarkCollection().find(withCursor(bookmarkFilter)).sort({ updatedAt: -1, _id: -1 }).limit(take).toArray() : [],
    includesType("file") ? fileCollection().find(withCursor(fileFilter)).sort({ updatedAt: -1, _id: -1 }).limit(take).toArray() : [],
    includesType("record") ? records.find(withCursor(recordFilter)).sort({ updatedAt: -1, _id: -1 }).limit(take).toArray() : [],
  ]);
  const all: Result[] = [
    ...goals.map((item) => ({ type: "goal" as const, id: item._id.toHexString(), title: item.title,
      preview: item.description.slice(0, 160), at: item.updatedAt })),
    ...tasks.map((item) => ({ type: "task" as const, id: item._id.toHexString(), title: item.title,
      preview: item.status, at: item.updatedAt })),
    ...notes.map((item) => ({ type: "note" as const, id: item._id.toHexString(), title: item.title,
      preview: item.body.slice(0, 160), at: item.updatedAt })),
    ...bookmarks.map((item) => ({ type: "bookmark" as const, id: item._id.toHexString(), title: item.title,
      preview: item.description.slice(0, 160), at: item.updatedAt })),
    ...files.map((item) => ({ type: "file" as const, id: item._id.toHexString(), title: item.filename,
      preview: `${item.mime} · ${item.size} B`, at: item.updatedAt })),
    ...custom.map((item) => {
      const collection = collectionById.get(item.collectionId.toHexString());
      const preview = collection?.fields.filter((field) => !field.retired && field.type !== "file")
        .flatMap((field) => item.values[field.key] ? [`${field.label}: ${item.values[field.key]}`] : [])
        .slice(0, 2).join(" · ").slice(0, 160) || collection?.name || "";
      return { type: "record" as const, id: item._id.toHexString(), title: item.title,
        preview, at: item.updatedAt };
    }),
  ].sort((a, b) => b.at.getTime() - a.at.getTime() || b.id.localeCompare(a.id));
  const page = all.slice(0, pageSize);
  const last = page.at(-1);
  const nextCursor = all.length > pageSize && last ? Buffer.from(JSON.stringify({ at: last.at.toISOString(), id: last.id }))
    .toString("base64url") : null;
  const pageIds = new Set(page.map((item) => item.id));
  const counts = await Promise.all([
    includesType("goal") ? goalCollection(db).countDocuments(base) : 0,
    includesType("task") ? taskCollection(db).countDocuments(taskFilter) : 0,
    includesType("note") ? noteCollection().countDocuments(noteFilter) : 0,
    includesType("bookmark") ? bookmarkCollection().countDocuments(bookmarkFilter) : 0,
    includesType("file") ? fileCollection().countDocuments(fileFilter) : 0,
    includesType("record") ? records.countDocuments(recordFilter) : 0,
  ]);
  return privateJson({ items: page.map(({ at, ...item }) => ({ ...item, updatedAt: at.toISOString() })),
    nextCursor, count: counts.reduce((sum, count) => sum + count, 0),
    goals: goals.filter((item) => pageIds.has(item._id.toHexString())).map(goalDto),
    tasks: tasks.filter((item) => pageIds.has(item._id.toHexString())).map(taskDto),
    scope: "Titles, notes, link metadata, file names/tags and custom record values. File contents are not indexed." });
}
