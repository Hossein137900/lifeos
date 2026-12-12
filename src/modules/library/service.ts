import { Decimal128, ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/src/core/db/client";
import { withMutationReceipt } from "@/src/core/db/mutation";
import { fileCollection } from "@/src/modules/files/service";
import { emitAutomationEvent } from "@/src/modules/automations/service";

const id = z.string().regex(/^[0-9a-f]{24}$/i);
export const bookSchema = z.object({ fileId: id, title: z.string().trim().min(2).max(160),
  category: z.string().trim().max(80).default(""), goalId: id.nullable().default(null), operationId: z.uuid() });
export const displaySchema = z.object({ currentPage: z.int().min(1).max(100000),
  pageCount: z.int().min(1).max(100000), layout: z.enum(["paged", "scroll"]),
  zoom: z.number().min(0.5).max(3), expectedVersion: z.int().positive(), operationId: z.uuid() });
export const pageActionSchema = z.object({ page: z.int().min(1).max(100000),
  action: z.enum(["bookmark", "unbookmark", "note"]), text: z.string().trim().max(4000).optional(),
  operationId: z.uuid() });
export const sessionSchema = z.object({ action: z.enum(["start", "finish"]),
  endPage: z.int().min(1).max(100000).optional(), operationId: z.uuid() });
export const sessionCorrectionSchema = z.object({ endPage: z.int().min(1).max(100000),
  reason: z.string().trim().min(2).max(200), expectedVersion: z.int().positive(), operationId: z.uuid() });
type Book = { _id: ObjectId; ownerId: string; fileId: ObjectId; title: string; category: string;
  goalId: ObjectId | null; currentPage: number; readPage: number; pageCount: number | null;
  layout: "paged" | "scroll"; zoom: number; bookmarks: number[];
  createdAt: Date; updatedAt: Date; deletedAt?: Date; version: number; schemaVersion: number };
type Annotation = { _id: ObjectId; ownerId: string; bookId: ObjectId; page: number; text: string;
  createdAt: Date; updatedAt: Date; version: number; schemaVersion: number };
type ReadingSession = { _id: ObjectId; ownerId: string; bookId: ObjectId; startedAt: Date;
  endedAt: Date | null; active: boolean; startPage: number; endPage: number | null;
  durationSeconds: number | null; createdAt: Date; updatedAt: Date; version: number; schemaVersion: number };
type SessionCorrection = { _id: ObjectId; ownerId: string; bookId: ObjectId; sessionId: ObjectId;
  fromPage: number; toPage: number; reason: string; createdAt: Date; updatedAt: Date;
  version: number; schemaVersion: number };
const books = () => getDb().collection<Book>("books");
const annotations = () => getDb().collection<Annotation>("annotations");
const sessions = () => getDb().collection<ReadingSession>("readingSessions");
const corrections = () => getDb().collection<SessionCorrection>("readingSessionCorrections");
const sessionDto = (item: ReadingSession) => ({ id: item._id.toHexString(),
  startedAt: item.startedAt.toISOString(), endedAt: item.endedAt?.toISOString() ?? null,
  startPage: item.startPage, endPage: item.endPage, durationSeconds: item.durationSeconds,
  version: item.version });
async function sessionPage(ownerId: string, bookId: ObjectId, cursor?: string) {
  if (cursor && !ObjectId.isValid(cursor)) throw new Error("INVALID_CURSOR");
  const items = await sessions().find({ ownerId, bookId, active: false,
    ...(cursor ? { _id: { $lt: new ObjectId(cursor) } } : {}) })
    .sort({ _id: -1 }).limit(21).toArray();
  return { items: items.slice(0, 20).map(sessionDto),
    nextCursor: items.length > 20 ? items[19]._id.toHexString() : null };
}
export async function listReadingSessions(ownerId: string, bookId: string, cursor?: string) {
  if (!ObjectId.isValid(bookId)) throw new Error("BOOK_NOT_FOUND");
  const book = await books().findOne({ _id: new ObjectId(bookId), ownerId,
    deletedAt: { $exists: false } });
  if (!book) throw new Error("BOOK_NOT_FOUND");
  return sessionPage(ownerId, book._id, cursor);
}
export const bookDto = (item: Book) => ({ id: item._id.toHexString(), fileId: item.fileId.toHexString(),
  title: item.title, category: item.category, goalId: item.goalId?.toHexString() ?? null,
  currentPage: item.currentPage, readPage: item.readPage, pageCount: item.pageCount,
  layout: item.layout, zoom: item.zoom, bookmarks: item.bookmarks, version: item.version });
export async function listBooks(ownerId: string) {
  return (await books().find({ ownerId, deletedAt: { $exists: false } }).sort({ updatedAt: -1 }).limit(50).toArray())
    .map(bookDto);
}
export async function getBook(ownerId: string, idString: string) {
  if (!ObjectId.isValid(idString)) return null;
  const book = await books().findOne({ _id: new ObjectId(idString), ownerId, deletedAt: { $exists: false } });
  if (!book) return null;
  const [notes, activeSession, recentSessions] = await Promise.all([
    annotations().find({ ownerId, bookId: book._id }).sort({ page: 1 }).limit(200).toArray(),
    sessions().findOne({ ownerId, bookId: book._id, active: true }),
    sessionPage(ownerId, book._id),
  ]);
  return { ...bookDto(book), notes: notes.map((item) => ({ page: item.page, text: item.text })),
    activeSession: activeSession ? { id: activeSession._id.toHexString(),
      startedAt: activeSession.startedAt.toISOString() } : null,
    recentSessions: recentSessions.items, nextSessionCursor: recentSessions.nextCursor };
}
export async function createBook(ownerId: string, raw: unknown) {
  const input = bookSchema.parse(raw);
  return withMutationReceipt(ownerId, input.operationId, "book.create", async (session) => {
    const file = await fileCollection().findOne({ _id: new ObjectId(input.fileId), ownerId, mime: "application/pdf",
      uploadStatus: "ready", deletedAt: { $exists: false } }, { session });
    if (!file) throw new Error("PDF_FILE_NOT_FOUND");
    if (input.goalId && !await getDb().collection("goals").findOne({ _id: new ObjectId(input.goalId), ownerId,
      deletedAt: { $exists: false } }, { session })) throw new Error("GOAL_NOT_FOUND");
    const now = new Date();
    const book: Book = { _id: new ObjectId(), ownerId, fileId: file._id, title: input.title,
      category: input.category, goalId: input.goalId ? new ObjectId(input.goalId) : null,
      currentPage: 1, readPage: 0, pageCount: null, layout: "paged", zoom: 1,
      bookmarks: [], createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 };
    await books().insertOne(book, { session });
    return bookDto(book);
  });
}
export async function updateDisplay(ownerId: string, idString: string, raw: unknown) {
  const input = displaySchema.parse(raw);
  if (!ObjectId.isValid(idString) || input.currentPage > input.pageCount) throw new Error("INVALID_PAGE");
  return withMutationReceipt(ownerId, input.operationId, "book.display", async (session) => {
    const book = await books().findOne({ _id: new ObjectId(idString), ownerId,
      version: input.expectedVersion, deletedAt: { $exists: false } }, { session });
    if (!book) throw new Error("BOOK_NOT_FOUND_OR_CONFLICT");
    const saved = await books().findOneAndUpdate({ _id: book._id, ownerId, version: book.version },
      { $set: { currentPage: input.currentPage, pageCount: input.pageCount, layout: input.layout,
        zoom: input.zoom, updatedAt: new Date() }, $inc: { version: 1 } }, { session, returnDocument: "after" });
    if (!saved) throw new Error("VERSION_CONFLICT");
    return bookDto(saved);
  });
}
export async function pageAction(ownerId: string, idString: string, raw: unknown) {
  const input = pageActionSchema.parse(raw);
  if (!ObjectId.isValid(idString)) throw new Error("BOOK_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, `book.${input.action}`, async (session) => {
    const book = await books().findOne({ _id: new ObjectId(idString), ownerId,
      deletedAt: { $exists: false } }, { session });
    if (!book) throw new Error("BOOK_NOT_FOUND");
    if (book.pageCount && input.page > book.pageCount) throw new Error("INVALID_PAGE");
    if (input.action === "note") {
      const now = new Date();
      await annotations().updateOne({ ownerId, bookId: book._id, page: input.page },
        { $set: { text: input.text ?? "", updatedAt: now },
          $setOnInsert: { _id: new ObjectId(), ownerId, bookId: book._id, page: input.page,
            createdAt: now, version: 1, schemaVersion: 1 } }, { upsert: true, session });
      return { page: input.page, text: input.text ?? "" };
    }
    const bookmarks = input.action === "bookmark" ? [...new Set([...book.bookmarks, input.page])].sort((a, b) => a - b)
      : book.bookmarks.filter((page) => page !== input.page);
    const saved = await books().findOneAndUpdate({ _id: book._id, ownerId },
      { $set: { bookmarks, updatedAt: new Date() }, $inc: { version: 1 } },
      { session, returnDocument: "after" });
    return { bookmarks, version: saved?.version ?? book.version + 1 };
  });
}
export async function readingSession(ownerId: string, idString: string, raw: unknown) {
  const input = sessionSchema.parse(raw);
  if (!ObjectId.isValid(idString)) throw new Error("BOOK_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, `reading.${input.action}`, async (session) => {
    const book = await books().findOne({ _id: new ObjectId(idString), ownerId,
      deletedAt: { $exists: false } }, { session });
    if (!book) throw new Error("BOOK_NOT_FOUND");
    const now = new Date();
    if (input.action === "start") {
      const current = await sessions().findOne({ ownerId, bookId: book._id, active: true }, { session });
      if (current) return { id: current._id.toHexString(), startedAt: current.startedAt.toISOString() };
      const item: ReadingSession = { _id: new ObjectId(), ownerId, bookId: book._id, startedAt: now,
        endedAt: null, active: true, startPage: book.currentPage, endPage: null, durationSeconds: null,
        createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 };
      await sessions().insertOne(item, { session });
      return { id: item._id.toHexString(), startedAt: now.toISOString() };
    }
    const current = await sessions().findOne({ ownerId, bookId: book._id, active: true }, { session });
    if (!current) throw new Error("SESSION_NOT_FOUND");
    if (!input.endPage || book.pageCount && input.endPage > book.pageCount) throw new Error("INVALID_PAGE");
    const durationSeconds = Math.max(0, Math.floor((now.getTime() - current.startedAt.getTime()) / 1000));
    await sessions().updateOne({ _id: current._id, ownerId, active: true }, { $set: { active: false,
      endedAt: now, endPage: input.endPage, durationSeconds, updatedAt: now }, $inc: { version: 1 } }, { session });
    const readPage = Math.max(book.readPage, input.endPage);
    await books().updateOne({ _id: book._id, ownerId }, { $set: { readPage, currentPage: input.endPage,
      updatedAt: now }, $inc: { version: 1 } }, { session });
    if (book.goalId) await getDb().collection("goalProgress").updateOne({ ownerId,
      sourceRef: `book:${book._id.toHexString()}` }, { $set: { goalId: book.goalId,
        delta: Decimal128.fromString(String(readPage)), occurredAt: now, updatedAt: now }, $setOnInsert: { _id: new ObjectId(), ownerId,
        sourceRef: `book:${book._id.toHexString()}`, createdAt: now, schemaVersion: 1 }, $inc: { version: 1 } },
      { upsert: true, session });
    await emitAutomationEvent(ownerId, "reading.finished", `book:${book._id.toHexString()}`,
      book.version + 1, book._id, {}, now, session);
    return { id: current._id.toHexString(), durationSeconds, readPage };
  });
}

/** Correct a finished session, then derive book and goal progress from all finished sessions. */
export async function correctReadingSession(ownerId: string, bookId: string, sessionId: string, raw: unknown) {
  const input = sessionCorrectionSchema.parse(raw);
  if (!ObjectId.isValid(bookId) || !ObjectId.isValid(sessionId)) throw new Error("SESSION_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "reading.session.correct", async (session) => {
    const book = await books().findOne({ _id: new ObjectId(bookId), ownerId,
      deletedAt: { $exists: false } }, { session });
    if (!book) throw new Error("BOOK_NOT_FOUND");
    if (book.pageCount && input.endPage > book.pageCount) throw new Error("INVALID_PAGE");
    const current = await sessions().findOne({ _id: new ObjectId(sessionId), ownerId,
      bookId: book._id, active: false }, { session });
    if (!current) throw new Error("SESSION_NOT_FOUND");
    if (current.version !== input.expectedVersion) throw new Error("VERSION_CONFLICT");
    if (!current.endPage) throw new Error("SESSION_NOT_FINISHED");
    const now = new Date();
    const updated = await sessions().findOneAndUpdate({ _id: current._id, ownerId,
      version: current.version, active: false }, { $set: { endPage: input.endPage,
      updatedAt: now }, $inc: { version: 1 } }, { session, returnDocument: "after" });
    if (!updated) throw new Error("VERSION_CONFLICT");
    await corrections().insertOne({ _id: new ObjectId(), ownerId, bookId: book._id,
      sessionId: current._id, fromPage: current.endPage, toPage: input.endPage,
      reason: input.reason, createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 }, { session });
    const highest = await sessions().find({ ownerId, bookId: book._id, active: false,
      endPage: { $type: "int" } }, { session }).sort({ endPage: -1 }).limit(1).next();
    const readPage = highest?.endPage ?? 0;
    const savedBook = await books().findOneAndUpdate({ _id: book._id, ownerId,
      version: book.version, deletedAt: { $exists: false } }, { $set: {
        readPage, currentPage: book.currentPage === current.endPage ? input.endPage : book.currentPage,
        updatedAt: now }, $inc: { version: 1 } }, { session, returnDocument: "after" });
    if (!savedBook) throw new Error("VERSION_CONFLICT");
    if (book.goalId) await getDb().collection("goalProgress").updateOne({ ownerId,
      sourceRef: `book:${book._id.toHexString()}` }, { $set: { goalId: book.goalId,
        delta: Decimal128.fromString(String(readPage)), occurredAt: now, updatedAt: now },
      $setOnInsert: { _id: new ObjectId(), ownerId,
        sourceRef: `book:${book._id.toHexString()}`, createdAt: now, schemaVersion: 1 },
      $inc: { version: 1 } }, { upsert: true, session });
    return { session: sessionDto(updated), readPage, bookVersion: savedBook.version };
  });
}
