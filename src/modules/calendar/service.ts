import { ObjectId, type ClientSession } from "mongodb";
import { z } from "zod";
import { getDb, getMongoClient } from "@/src/core/db/client";
import { withMutationReceipt } from "@/src/core/db/mutation";
import { dateMinusDays, localDate, validDateOnly } from "@/src/core/time/local-date";
import { occurrencesBetween, resolveLocalDateTime, type RecurrenceRule } from "@/src/core/time/recurrence";
import { taskCollection } from "@/src/modules/goals/repository";
import { getPreferences } from "@/src/design/preferences";

const dateOnly = z.string().refine(validDateOnly, "Invalid date");
const recurrenceSchema = z.object({
  calendar: z.enum(["gregorian", "persian"]),
  frequency: z.enum(["daily", "weekly", "monthly", "yearly"]), interval: z.int().min(1).max(12),
  weekdays: z.array(z.int().min(0).max(6)).max(7).default([]), monthEndPolicy: z.enum(["skip", "last-day"]).default("skip"),
  untilDate: dateOnly.nullable().default(null)
});
export const eventInputSchema = z.object({
  title: z.string().trim().min(2).max(200), allDay: z.boolean(),
  startDate: dateOnly, endDate: dateOnly.nullable().default(null), localTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().default(null),
  durationMinutes: z.int().min(1).max(10080).nullable().default(null), timezone: z.string().trim().min(1).max(100),
  recurrence: recurrenceSchema.nullable().default(null), operationId: z.uuid()
}).refine((value) => !value.endDate || value.endDate >= value.startDate,
  { message: "DATE_ORDER" }).refine((value) => value.allDay || !!value.localTime && !!value.durationMinutes,
    { message: "TIMED_EVENT_NEEDS_TIME" });
export const eventUpdateSchema = eventInputSchema.and(z.object({ expectedVersion: z.int().positive() }));
export const occurrenceUpdateSchema = z.object({ titleOverride: z.string().trim().min(2).max(200).nullable().optional(),
  localTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
  status: z.enum(["scheduled", "cancelled"]).optional(), expectedVersion: z.int().positive(), operationId: z.uuid() });

export type CalendarEventDocument = {
  _id: ObjectId; ownerId: string; title: string; allDay: boolean;
  startDate: string; endDate: string | null; localTime: string | null; durationMinutes: number | null;
  startAt: Date | null; endAt: Date | null; timezone: string; recurrenceId: ObjectId | null;
  createdAt: Date; updatedAt: Date; version: number; schemaVersion: number; deletedAt?: Date
};
export type SeriesDocument = RecurrenceRule & {
  _id: ObjectId; ownerId: string; sourceType: "calendarEvent"; sourceId: ObjectId;
  localTime: string; timezone: string; materializedThrough?: string; extensionRetryAt?: Date;
  createdAt: Date; updatedAt: Date; version: number; schemaVersion: number; deletedAt?: Date
};
export type OccurrenceDocument = {
  _id: ObjectId; ownerId: string; seriesId: ObjectId; sourceId: ObjectId; date: string;
  startAt: Date | null; endAt: Date | null; endDate: string | null; timezone?: string;
  titleOverride: string | null; status: "scheduled" | "done" | "cancelled";
  edited: boolean; createdAt: Date; updatedAt: Date; version: number; schemaVersion: number
};
export const eventCollection = () => getDb().collection<CalendarEventDocument>("calendarEvents");
export const seriesCollection = () => getDb().collection<SeriesDocument>("recurrenceSeries");
export const occurrenceCollection = () => getDb().collection<OccurrenceDocument>("occurrences");
export const eventDto = (item: CalendarEventDocument) => ({
  id: item._id.toHexString(), title: item.title,
  allDay: item.allDay, startDate: item.startDate, endDate: item.endDate, localTime: item.localTime,
  durationMinutes: item.durationMinutes, timezone: item.timezone, recurrenceId: item.recurrenceId?.toHexString() ?? null,
  startAt: item.startAt?.toISOString() ?? null, endAt: item.endAt?.toISOString() ?? null, version: item.version
});

function dateSpan(start: string, end: string | null) {
  return end ? Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000) : 0;
}

export async function materializeSeries(ownerId: string, event: CalendarEventDocument, series: SeriesDocument,
  from: string, through: string, session?: ClientSession) {
  if (from > through) return 0;
  const dates = occurrencesBetween(series, from, through);
  const now = new Date();
  for (const date of dates) {
    const instant = event.allDay ? null : resolveLocalDateTime(date, series.localTime, series.timezone).instant;
    const endAt = instant && event.durationMinutes ? new Date(instant.getTime() + event.durationMinutes * 60000) : null;
    const endDate = event.allDay ? dateMinusDays(date, -dateSpan(event.startDate, event.endDate)) : null;
    await occurrenceCollection().updateOne({ ownerId, seriesId: series._id, date },
      {
        $setOnInsert: {
          _id: new ObjectId(), ownerId, seriesId: series._id, sourceId: event._id, date,
          startAt: instant, endAt, endDate, timezone: series.timezone,
          titleOverride: null, status: "scheduled", edited: false,
          createdAt: now, updatedAt: now, version: 1, schemaVersion: 1
        }
      }, { upsert: true, session });
  }
  return dates.length;
}

export async function createCalendarEvent(ownerId: string, raw: unknown) {
  const input = eventInputSchema.parse(raw);
  const resolved = input.allDay ? null : resolveLocalDateTime(input.startDate, input.localTime!, input.timezone);
  return withMutationReceipt(ownerId, input.operationId, "calendar.create", async (session) => {
    const now = new Date();
    const seriesId = input.recurrence ? new ObjectId() : null;
    const event: CalendarEventDocument = {
      _id: new ObjectId(), ownerId, title: input.title, allDay: input.allDay,
      startDate: input.startDate, endDate: input.endDate, localTime: input.localTime, durationMinutes: input.durationMinutes,
      startAt: resolved?.instant ?? null, endAt: resolved && input.durationMinutes ? new Date(resolved.instant.getTime() + input.durationMinutes * 60000) : null,
      timezone: input.timezone, recurrenceId: seriesId, createdAt: now, updatedAt: now, version: 1, schemaVersion: 1
    };
    await eventCollection().insertOne(event, { session });
    if (input.recurrence && seriesId) {
      const through = dateMinusDays(localDate(now, input.timezone), -90);
      const series: SeriesDocument = {
        _id: seriesId, ownerId, sourceType: "calendarEvent", sourceId: event._id,
        startDate: input.startDate, calendar: input.recurrence.calendar, frequency: input.recurrence.frequency,
        interval: input.recurrence.interval, weekdays: input.recurrence.weekdays, monthEndPolicy: input.recurrence.monthEndPolicy,
        untilDate: input.recurrence.untilDate, localTime: input.localTime ?? "00:00", timezone: input.timezone,
        materializedThrough: through,
        createdAt: now, updatedAt: now, version: 1, schemaVersion: 1
      };
      await seriesCollection().insertOne(series, { session });
      const today = localDate(now, input.timezone);
      await materializeSeries(ownerId, event, series, today > event.startDate ? today : event.startDate,
        through, session);
    }
    return { ...eventDto(event), adjustedForDst: resolved?.adjusted ?? false, ambiguousTime: resolved?.ambiguous ?? false };
  });
}

export async function listCalendar(ownerId: string, from: string, through: string, locale: "fa" | "en") {
  if (!validDateOnly(from) || !validDateOnly(through) || from > through || dateSpan(from, through) > 42) throw new Error("INVALID_RANGE");
  const timezone = (await getPreferences(ownerId)).timezone;
  const [events, occurrences, dueDateTasks, timedTasks] = await Promise.all([
    eventCollection().find({
      ownerId, recurrenceId: null, deletedAt: { $exists: false }, startDate: { $lte: through },
      $or: [{ endDate: { $gte: from } }, { endDate: null, startDate: { $gte: from } }]
    }).limit(200).toArray(),
    occurrenceCollection().find({ ownerId, date: { $gte: from, $lte: through }, status: "scheduled" }).limit(200).toArray(),
    taskCollection(getDb()).find({ ownerId, deletedAt: { $exists: false }, dueDate: { $gte: from, $lte: through } }).limit(200).toArray(),
    taskCollection(getDb()).find({
      ownerId, deletedAt: { $exists: false }, dueAt: {
        $gte: resolveLocalDateTime(from, "00:00", timezone).instant,
        $lt: resolveLocalDateTime(dateMinusDays(through, -1), "00:00", timezone).instant
      }
    }).limit(200).toArray(),
  ]);
  const templates = await eventCollection().find({ ownerId, _id: { $in: occurrences.map((item) => item.sourceId) }, deletedAt: { $exists: false } }).toArray();
  const byId = new Map(templates.map((item) => [item._id.toHexString(), item]));
  const items = [
    ...events.map((item) => ({
      id: item._id.toHexString(), sourceType: "event" as const, sourceId: item._id.toHexString(),
      date: item.startDate, title: item.title, allDay: item.allDay, startAt: item.startAt?.toISOString() ?? null,
      endAt: item.endAt?.toISOString() ?? null, href: `/${locale}/calendar/events/${item._id.toHexString()}`
    })),
    ...occurrences.flatMap((item) => {
      const source = byId.get(item.sourceId.toHexString()); if (!source) return [];
      return [{
        id: item._id.toHexString(), sourceType: "occurrence" as const, sourceId: source._id.toHexString(),
        date: item.date, title: item.titleOverride || source.title, allDay: source.allDay,
        startAt: item.startAt?.toISOString() ?? null, endAt: item.endAt?.toISOString() ?? null,
        href: `/${locale}/calendar/events/${source._id.toHexString()}`
      }];
    }),
    ...dueDateTasks.map((item) => ({
      id: item._id.toHexString(), sourceType: "task" as const, sourceId: item._id.toHexString(),
      date: item.dueDate!, title: item.title, allDay: true, startAt: null, endAt: null, href: `/${locale}/tasks/${item._id.toHexString()}`
    })),
    ...timedTasks.filter((item) => !item.dueDate).map((item) => ({
      id: item._id.toHexString(), sourceType: "task" as const,
      sourceId: item._id.toHexString(), date: localDate(item.dueAt!, timezone), title: item.title,
      allDay: false, startAt: item.dueAt!.toISOString(), endAt: null, href: `/${locale}/tasks/${item._id.toHexString()}`
    })),
  ].sort((a, b) => a.date.localeCompare(b.date) || (a.startAt || "").localeCompare(b.startAt || "") || a.id.localeCompare(b.id));
  return { items, timezone, from, through };
}

export async function updateCalendarEvent(ownerId: string, id: string, raw: unknown) {
  const input = eventUpdateSchema.parse(raw);
  if (!ObjectId.isValid(id)) throw new Error("EVENT_NOT_FOUND");
  const resolved = input.allDay ? null : resolveLocalDateTime(input.startDate, input.localTime!, input.timezone);
  return withMutationReceipt(ownerId, input.operationId, "calendar.update", async (session) => {
    const old = await eventCollection().findOne({ _id: new ObjectId(id), ownerId, version: input.expectedVersion,
      deletedAt: { $exists: false } }, { session });
    if (!old) throw new Error("EVENT_NOT_FOUND_OR_CONFLICT");
    const now = new Date();
    const seriesId = input.recurrence ? old.recurrenceId ?? new ObjectId() : null;
    const event = await eventCollection().findOneAndUpdate({ _id: old._id, ownerId, version: old.version },
      { $set: { title: input.title, allDay: input.allDay, startDate: input.startDate, endDate: input.endDate,
        localTime: input.localTime, durationMinutes: input.durationMinutes, timezone: input.timezone, recurrenceId: seriesId,
        startAt: resolved?.instant ?? null, endAt: resolved && input.durationMinutes ? new Date(resolved.instant.getTime() + input.durationMinutes * 60000) : null,
        updatedAt: now }, $inc: { version: 1 } }, { session, returnDocument: "after" });
    if (!event) throw new Error("EVENT_NOT_FOUND_OR_CONFLICT");
    const today = localDate(now, input.timezone);
    if (old.recurrenceId) {
      const oldToday = localDate(now, old.timezone);
      await occurrenceCollection().updateMany({ ownerId, seriesId: old.recurrenceId,
        timezone: { $exists: false } }, { $set: { timezone: old.timezone } }, { session });
      if (old.title !== input.title) {
        await occurrenceCollection().updateMany({ ownerId, seriesId: old.recurrenceId,
          date: { $lt: oldToday }, titleOverride: null },
        { $set: { titleOverride: old.title, updatedAt: now }, $inc: { version: 1 } }, { session });
      }
      await occurrenceCollection().deleteMany({ ownerId, seriesId: old.recurrenceId,
        date: { $gte: oldToday }, status: { $ne: "done" } }, { session });
      if (!input.recurrence) await seriesCollection().updateOne({ _id: old.recurrenceId, ownerId },
        { $set: { deletedAt: now, updatedAt: now }, $inc: { version: 1 } }, { session });
    }
    if (input.recurrence && seriesId) {
      const rule = { startDate: input.startDate, calendar: input.recurrence.calendar,
        frequency: input.recurrence.frequency, interval: input.recurrence.interval,
        weekdays: input.recurrence.weekdays, monthEndPolicy: input.recurrence.monthEndPolicy,
        untilDate: input.recurrence.untilDate, localTime: input.localTime ?? "00:00", timezone: input.timezone,
        materializedThrough: dateMinusDays(today, -90) };
      await seriesCollection().updateOne({ _id: seriesId, ownerId },
        { $set: { ...rule, updatedAt: now }, $setOnInsert: { _id: seriesId, ownerId, sourceType: "calendarEvent",
          sourceId: event._id, createdAt: now, schemaVersion: 1 }, $inc: { version: 1 } }, { upsert: true, session });
      const series = await seriesCollection().findOne({ _id: seriesId, ownerId }, { session });
      if (!series) throw new Error("SERIES_MISSING");
      await materializeSeries(ownerId, event, series, today > event.startDate ? today : event.startDate,
        dateMinusDays(today, -90), session);
    }
    return { ...eventDto(event), adjustedForDst: resolved?.adjusted ?? false, ambiguousTime: resolved?.ambiguous ?? false };
  });
}

/** Extend one series in a bounded transaction so calendar views remain useful after the first 90 days. */
export async function extendOneCalendarSeries(now = new Date()): Promise<boolean> {
  const threshold = dateMinusDays(now.toISOString().slice(0, 10), -89);
  const candidate = await seriesCollection().findOne({ deletedAt: { $exists: false }, $and: [
    { $or: [{ materializedThrough: { $exists: false } }, { materializedThrough: { $lt: threshold } }] },
    { $or: [{ extensionRetryAt: { $exists: false } }, { extensionRetryAt: { $lte: now } }] },
  ] },
  { sort: { materializedThrough: 1, _id: 1 } });
  if (!candidate) return false;
  const session = getMongoClient().startSession();
  try {
    await session.withTransaction(async () => {
      const series = await seriesCollection().findOne({ _id: candidate._id, ownerId: candidate.ownerId,
        version: candidate.version, deletedAt: { $exists: false } }, { session });
      if (!series) return;
      const event = await eventCollection().findOne({ _id: series.sourceId, ownerId: series.ownerId,
        deletedAt: { $exists: false } }, { session });
      if (!event) {
        await seriesCollection().updateOne({ _id: series._id, version: series.version },
          { $set: { deletedAt: now, updatedAt: now }, $inc: { version: 1 } }, { session });
        return;
      }
      const today = localDate(now, series.timezone);
      const start = series.materializedThrough ? dateMinusDays(series.materializedThrough, -1)
        : today > series.startDate ? today : series.startDate;
      const horizon = dateMinusDays(today, -90);
      const through = dateMinusDays(start, -180) < horizon ? dateMinusDays(start, -180) : horizon;
      if (start <= through) await materializeSeries(series.ownerId, event, series, start, through, session);
      await seriesCollection().updateOne({ _id: series._id, ownerId: series.ownerId, version: series.version },
        { $set: { materializedThrough: through, updatedAt: now }, $unset: { extensionRetryAt: "" },
          $inc: { version: 1 } }, { session });
    });
    return true;
  } catch {
    await seriesCollection().updateOne({ _id: candidate._id, version: candidate.version },
      { $set: { extensionRetryAt: new Date(Date.now() + 60000) } });
    return true;
  }
  finally { await session.endSession(); }
}

export async function deleteCalendarEvent(ownerId: string, id: string, expectedVersion: number, operationId: string) {
  if (!ObjectId.isValid(id)) throw new Error("EVENT_NOT_FOUND");
  return withMutationReceipt(ownerId, operationId, "calendar.delete", async (session) => {
    const now = new Date();
    const event = await eventCollection().findOneAndUpdate({ _id: new ObjectId(id), ownerId, version: expectedVersion,
      deletedAt: { $exists: false } }, { $set: { deletedAt: now, updatedAt: now }, $inc: { version: 1 } },
    { session, returnDocument: "after" });
    if (!event) throw new Error("EVENT_NOT_FOUND_OR_CONFLICT");
    if (event.recurrenceId) {
      await seriesCollection().updateOne({ _id: event.recurrenceId, ownerId },
        { $set: { deletedAt: now, updatedAt: now }, $inc: { version: 1 } }, { session });
      await occurrenceCollection().deleteMany({ ownerId, seriesId: event.recurrenceId,
        date: { $gte: localDate(now, event.timezone) } }, { session });
    }
    return { deleted: true, id };
  });
}

export async function updateOccurrence(ownerId: string, id: string, raw: unknown) {
  const input = occurrenceUpdateSchema.parse(raw);
  if (!ObjectId.isValid(id)) throw new Error("OCCURRENCE_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "calendar.occurrence.update", async (session) => {
    const old = await occurrenceCollection().findOne({ _id: new ObjectId(id), ownerId, version: input.expectedVersion }, { session });
    if (!old) throw new Error("OCCURRENCE_NOT_FOUND_OR_CONFLICT");
    const event = await eventCollection().findOne({ _id: old.sourceId, ownerId, deletedAt: { $exists: false } }, { session });
    if (!event) throw new Error("EVENT_NOT_FOUND");
    const changes: Partial<OccurrenceDocument> = { edited: true, updatedAt: new Date() };
    if (input.titleOverride !== undefined) changes.titleOverride = input.titleOverride;
    if (input.status !== undefined) changes.status = input.status;
    if (input.localTime && !event.allDay) {
      const series = await seriesCollection().findOne({ _id: old.seriesId, ownerId }, { session });
      if (!series) throw new Error("SERIES_MISSING");
      changes.startAt = resolveLocalDateTime(old.date, input.localTime, old.timezone ?? series.timezone).instant;
      changes.endAt = new Date(changes.startAt.getTime() + (event.durationMinutes ?? 60) * 60000);
    }
    const updated = await occurrenceCollection().findOneAndUpdate({ _id: old._id, ownerId, version: old.version },
      { $set: changes, $inc: { version: 1 } }, { session, returnDocument: "after" });
    if (!updated) throw new Error("OCCURRENCE_NOT_FOUND_OR_CONFLICT");
    return { id: updated._id.toHexString(), date: updated.date, title: updated.titleOverride || event.title,
      startAt: updated.startAt?.toISOString() ?? null, status: updated.status, version: updated.version };
  });
}
