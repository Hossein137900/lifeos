import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { BSON, Decimal128, ObjectId } from "mongodb";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localDate } from "../../src/core/time/local-date";

let replica: MongoMemoryReplSet;

beforeAll(async () => {
  replica = await MongoMemoryReplSet.create({
    replSet: { count: 1, name: "rs0", storageEngine: "wiredTiger" },
    instanceOpts: [{ launchTimeout: 60000 }],
  });
  process.env.MONGODB_URI = replica.getUri();
  process.env.MONGODB_DB = "lifeos_test";
}, 120000);

afterAll(async () => {
  const { getMongoClient } = await import("../../src/core/db/client");
  await getMongoClient().close();
  if (replica) await replica.stop();
});

describe("transactional goal to notification flow", () => {
  it("atomically creates a goal, task, event and job; worker is idempotent and owner scoped", async () => {
    const [{ getDb }, { ensureIndexes }, { createGoalWithTask }, { processOneJob }] = await Promise.all([
      import("../../src/core/db/client"), import("../../src/core/db/indexes"),
      import("../../src/modules/goals/service"), import("../../src/core/jobs/worker"),
    ]);
    const db = getDb();
    await ensureIndexes(db);
    await db.collection<{ _id: string; name: string; email: string; emailVerified: boolean }>("user").insertMany([
      { _id: "owner-a", name: "A", email: "a@example.test", emailVerified: true },
      { _id: "owner-b", name: "B", email: "b@example.test", emailVerified: true },
    ]);
    const operationId = crypto.randomUUID();
    const created = await createGoalWithTask("owner-a", { title: "Learn Persian", description: "Daily practice", taskTitle: "Read one page", operationId });
    const replay = await createGoalWithTask("owner-a", { title: "Learn Persian", description: "Daily practice", taskTitle: "Read one page", operationId });
    expect(replay.replayed).toBe(true);
    expect(replay.goalId).toBe(created.goalId);
    expect(await db.collection("goals").countDocuments({ ownerId: "owner-a" })).toBe(1);
    expect(await db.collection("outboxEvents").countDocuments({ ownerId: "owner-a" })).toBe(1);
    expect(await db.collection("jobs").countDocuments({ ownerId: "owner-a" })).toBe(1);
    expect(await processOneJob()).toBe(true);
    expect(await processOneJob()).toBe(false);
    expect(await db.collection("notifications").countDocuments({ ownerId: "owner-a" })).toBe(1);
    expect(await db.collection("automationEffects").countDocuments({ ownerId: "owner-a" })).toBe(1);
    expect(await db.collection("notifications").countDocuments({ ownerId: "owner-b" })).toBe(0);
    expect(await db.collection("goals").findOne({ _id: new ObjectId(created.goalId), ownerId: "owner-b" })).toBeNull();
  }, 120000);

  it("does not process a job after the owner has been deleted", async () => {
    const [{ getDb }, { createGoalWithTask }, { processOneJob }] = await Promise.all([
      import("../../src/core/db/client"), import("../../src/modules/goals/service"), import("../../src/core/jobs/worker"),
    ]);
    const db = getDb();
    await db.collection<{ _id: string }>("user").insertOne({ _id: "deleted-owner" });
    const created = await createGoalWithTask("deleted-owner", {
      title: "Temporary goal", description: "", taskTitle: "Temporary task", operationId: crypto.randomUUID(),
    });
    await db.collection<{ _id: string }>("user").deleteOne({ _id: "deleted-owner" });
    expect(await processOneJob()).toBe(true);
    expect(await db.collection("notifications").countDocuments({ ownerId: "deleted-owner" })).toBe(0);
    expect(await db.collection("jobs").findOne({ ownerId: "deleted-owner" })).toMatchObject({ status: "dead", lastErrorCode: "OWNER_OR_EVENT_MISSING" });
    expect(created.goalId).toBeTruthy();
  }, 120000);

  it("keeps task progress and links atomic, idempotent and owner scoped", async () => {
    const [{ getDb }, { createGoalWithTask }, tasks, goals, links] = await Promise.all([
      import("../../src/core/db/client"), import("../../src/modules/goals/service"),
      import("../../src/modules/tasks/service"), import("../../src/modules/goals/manage"),
      import("../../src/core/relations/service"),
    ]);
    const db = getDb();
    const created = await createGoalWithTask("owner-a", { title: "Run ten times", description: "", taskTitle: "Start", operationId: crypto.randomUUID() });
    const operationId = crypto.randomUUID();
    const input = { title: "Run today", goalId: created.goalId, operationId };
    const first = await tasks.createTask("owner-a", input);
    const again = await tasks.createTask("owner-a", input);
    expect(again.replayed).toBe(true);
    expect(again.value.id).toBe(first.value.id);
    expect(await db.collection("tasks").countDocuments({ ownerId: "owner-a", title: "Run today" })).toBe(1);
    await expect(tasks.createTask("owner-b", { ...input, operationId: crypto.randomUUID() })).rejects.toThrow("GOAL_NOT_FOUND");
    const done = await tasks.updateTask("owner-a", first.value.id,
      { status: "done", expectedVersion: first.value.version, operationId: crypto.randomUUID() });
    expect(await goals.goalProgress("owner-a", created.goalId)).toBe("1");
    const open = await tasks.updateTask("owner-a", first.value.id,
      { status: "open", expectedVersion: done.value.version, operationId: crypto.randomUUID() });
    expect(await goals.goalProgress("owner-a", created.goalId)).toBe("0");
    await expect(tasks.updateTask("owner-b", first.value.id,
      { status: "done", expectedVersion: open.value.version, operationId: crypto.randomUUID() })).rejects.toThrow("TASK_NOT_FOUND");
    const relation = await links.createLink("owner-a", { source: { type: "goal", id: created.goalId },
      target: { type: "task", id: first.value.id }, relationType: "related", operationId: crypto.randomUUID() });
    const found = await links.listLinks("owner-a", { type: "task", id: first.value.id }, "en");
    expect(found).toHaveLength(1);
    expect(found?.[0].id).toBe(relation.value.id);
    await expect(links.createLink("owner-b", { source: { type: "goal", id: created.goalId },
      target: { type: "task", id: first.value.id }, relationType: "related", operationId: crypto.randomUUID() })).rejects.toThrow("ENTITY_NOT_FOUND");
    expect(await links.listLinks("owner-b", { type: "task", id: first.value.id }, "en")).toBeNull();
    expect(await links.removeLink("owner-a", relation.value.id, found![0].version)).toBe(true);
    expect(await links.listLinks("owner-a", { type: "goal", id: created.goalId }, "en")).toEqual([]);
  }, 120000);

  it("tombstones both directions of project links when a project is deleted", async () => {
    const [{ getDb }, projects, notes, links] = await Promise.all([
      import("../../src/core/db/client"), import("../../src/modules/projects/service"),
      import("../../src/modules/notes/service"), import("../../src/core/relations/service"),
    ]);
    const project = await projects.createProject("owner-a", { title: "Linked project",
      operationId: crypto.randomUUID() });
    const note = await notes.createNote("owner-a", { title: "Linked note", body: "Context",
      operationId: crypto.randomUUID() });
    const first = await links.createLink("owner-a", { source: { type: "project", id: project.value.id },
      target: { type: "note", id: note.value.id }, relationType: "supports", operationId: crypto.randomUUID() });
    const second = await links.createLink("owner-a", { source: { type: "note", id: note.value.id },
      target: { type: "project", id: project.value.id }, relationType: "supports", operationId: crypto.randomUUID() });
    expect(await links.listLinks("owner-a", { type: "note", id: note.value.id }, "en")).toHaveLength(2);
    await expect(projects.deleteProject("owner-b", project.value.id, project.value.version,
      crypto.randomUUID())).rejects.toThrow("PROJECT_NOT_FOUND_OR_CONFLICT");
    const operationId = crypto.randomUUID();
    const deleted = await projects.deleteProject("owner-a", project.value.id, project.value.version, operationId);
    expect(deleted.value.deleted).toBe(true);
    expect((await projects.deleteProject("owner-a", project.value.id, project.value.version, operationId)).replayed).toBe(true);
    expect(await links.listLinks("owner-a", { type: "note", id: note.value.id }, "en")).toEqual([]);
    expect(await links.listLinks("owner-a", { type: "project", id: project.value.id }, "en")).toBeNull();
    expect(await getDb().collection("entityLinks").countDocuments({ _id: { $in: [new ObjectId(first.value.id),
      new ObjectId(second.value.id)] }, ownerId: "owner-a", deletedAt: { $type: "date" } })).toBe(2);
  }, 120000);

  it("keeps note and bookmark versions private and recovers an idempotent create", async () => {
    const [notes, bookmarks] = await Promise.all([
      import("../../src/modules/notes/service"), import("../../src/modules/bookmarks/service"),
    ]);
    const operationId = crypto.randomUUID();
    const first = await notes.createNote("owner-a", { title: "Today", body: "Read one chapter", operationId });
    const retry = await notes.createNote("owner-a", { title: "Today", body: "Read one chapter", operationId });
    expect(retry.replayed).toBe(true);
    expect(first.value.id).toBe(retry.value.id);
    await expect(notes.updateNote("owner-b", first.value.id, { body: "Changed", expectedVersion: 1,
      operationId: crypto.randomUUID() })).rejects.toThrow("NOTE_NOT_FOUND");
    const updated = await notes.updateNote("owner-a", first.value.id, { body: "Read two chapters", expectedVersion: 1,
      operationId: crypto.randomUUID() });
    expect(updated.value.version).toBe(2);
    await expect(notes.updateNote("owner-a", first.value.id, { body: "Stale", expectedVersion: 1,
      operationId: crypto.randomUUID() })).rejects.toThrow("VERSION_CONFLICT");
    const saved = await bookmarks.createBookmark("owner-a", { url: "https://example.test/article", title: "Article",
      description: "Later", operationId: crypto.randomUUID() });
    expect(saved.value.url).toBe("https://example.test/article");
    expect(bookmarks.createBookmark("owner-a", { url: "javascript:alert(1)", title: "Bad",
      operationId: crypto.randomUUID() })).rejects.toThrow();
    expect(await bookmarks.bookmarkCollection().findOne({ _id: new ObjectId(saved.value.id), ownerId: "owner-b" })).toBeNull();
  }, 120000);

  it("converts an inbox item once and keeps its provenance owner scoped", async () => {
    const [{ getDb }, inbox] = await Promise.all([
      import("../../src/core/db/client"), import("../../src/modules/inbox/service"),
    ]);
    const first = await inbox.captureInbox("owner-a", { kind: "text", content: "Plan tomorrow",
      draft: true, operationId: crypto.randomUUID() });
    await expect(inbox.convertInbox("owner-b", first.value.id, { targetType: "note", title: "Tomorrow",
      expectedVersion: first.value.version, operationId: crypto.randomUUID() })).rejects.toThrow("INBOX_NOT_FOUND");
    const operationId = crypto.randomUUID();
    const input = { targetType: "note" as const, title: "Tomorrow", expectedVersion: first.value.version, operationId };
    const converted = await inbox.convertInbox("owner-a", first.value.id, input);
    const replay = await inbox.convertInbox("owner-a", first.value.id, input);
    expect(replay.replayed).toBe(true);
    expect(converted.value.id).toBe(replay.value.id);
    const another = await inbox.convertInbox("owner-a", first.value.id, { ...input, operationId: crypto.randomUUID() });
    expect(another.value.alreadyConverted).toBe(true);
    expect(await getDb().collection("notes").countDocuments({ ownerId: "owner-a", title: "Tomorrow" })).toBe(1);
    expect(await getDb().collection("inboxItems").findOne({ _id: new ObjectId(first.value.id) })).toMatchObject({
      convertedTo: { type: "note", id: new ObjectId(converted.value.id) },
    });
  }, 120000);

  it("records one local habit occurrence and resynchronizes goal progress when schedule changes", async () => {
    const [habits, goals, { createGoalWithTask }, { weekday }] = await Promise.all([
      import("../../src/modules/habits/service"), import("../../src/modules/goals/manage"),
      import("../../src/modules/goals/service"), import("../../src/core/time/local-date"),
    ]);
    const goal = await createGoalWithTask("owner-a", { title: "Daily movement", description: "",
      taskTitle: "Start movement", operationId: crypto.randomUUID() });
    const habit = await habits.createHabit("owner-a", { title: "Walk", targetCount: 1, unit: "times",
      activeWeekdays: [0, 1, 2, 3, 4, 5, 6], restDates: [], goalId: goal.goalId, operationId: crypto.randomUUID() });
    const date = "2026-12-09";
    const operationId = crypto.randomUUID();
    const entry = await habits.recordHabit("owner-a", habit.value.id, { occurrenceDate: date, count: 1,
      expectedVersion: 0, operationId });
    expect((await habits.recordHabit("owner-a", habit.value.id, { occurrenceDate: date, count: 1,
      expectedVersion: 0, operationId })).replayed).toBe(true);
    expect(await goals.goalProgress("owner-a", goal.goalId)).toBe("1");
    await expect(habits.recordHabit("owner-b", habit.value.id, { occurrenceDate: date, count: 1,
      expectedVersion: 0, operationId: crypto.randomUUID() })).rejects.toThrow("HABIT_NOT_FOUND");
    const changed = await habits.updateHabit("owner-a", habit.value.id, { activeWeekdays: [(weekday(date) + 1) % 7],
      expectedVersion: habit.value.version, operationId: crypto.randomUUID() });
    expect(changed.value.activeWeekdays).not.toContain(weekday(date));
    expect(await goals.goalProgress("owner-a", goal.goalId)).toBe("0");
    await habits.recordHabit("owner-a", habit.value.id, { occurrenceDate: date, count: 0,
      expectedVersion: entry.value.version, operationId: crypto.randomUUID() });
    expect(await habits.habitEntryCollection().countDocuments({ ownerId: "owner-a", habitId: new ObjectId(habit.value.id), occurrenceDate: date })).toBe(1);
  }, 120000);

  it("keeps focus time from server timestamps across pause, resume and owner boundaries", async () => {
    const focus = await import("../../src/modules/focus/service");
    const start = await focus.startFocus("owner-a", { kind: "focus", taskId: null, bookId: null,
      operationId: crypto.randomUUID() });
    await expect(focus.startFocus("owner-a", { kind: "break", taskId: null, bookId: null,
      operationId: crypto.randomUUID() })).rejects.toThrow("FOCUS_ALREADY_ACTIVE");
    await expect(focus.focusAction("owner-b", start.value.id, { action: "pause", expectedVersion: start.value.version,
      operationId: crypto.randomUUID() })).rejects.toThrow("FOCUS_NOT_FOUND_OR_CONFLICT");
    const paused = await focus.focusAction("owner-a", start.value.id, { action: "pause", expectedVersion: start.value.version,
      operationId: crypto.randomUUID() });
    const pausedDoc = await focus.focusCollection().findOne({ _id: new ObjectId(start.value.id), ownerId: "owner-a" });
    expect(pausedDoc).not.toBeNull();
    expect(focus.elapsedMs(pausedDoc!, new Date(Date.now() + 5000))).toBeLessThan(1000);
    const resumed = await focus.focusAction("owner-a", start.value.id, { action: "resume", expectedVersion: paused.value.version,
      operationId: crypto.randomUUID() });
    const ended = await focus.focusAction("owner-a", start.value.id, { action: "end", expectedVersion: resumed.value.version,
      operationId: crypto.randomUUID() });
    expect(ended.value.active).toBe(false);
    expect(ended.value.endedAt).toBeTruthy();
    expect(await focus.focusCollection().countDocuments({ ownerId: "owner-a", active: true })).toBe(0);
  }, 120000);

  it("materializes a bounded recurring calendar series and keeps a task as the source of truth", async () => {
    const [calendar, { dateMinusDays, localDate }, { getDb }] = await Promise.all([
      import("../../src/modules/calendar/service"), import("../../src/core/time/local-date"),
      import("../../src/core/db/client"),
    ]);
    const today = localDate(new Date(), "Asia/Tehran");
    const startDate = dateMinusDays(today, -3);
    const operationId = crypto.randomUUID();
    const input = { title: "Daily review", allDay: true, startDate, endDate: null,
      localTime: null, durationMinutes: null, timezone: "Asia/Tehran",
      recurrence: { calendar: "persian" as const, frequency: "daily" as const, interval: 1,
        weekdays: [], monthEndPolicy: "skip" as const, untilDate: dateMinusDays(today, -8) }, operationId };
    const event = await calendar.createCalendarEvent("owner-a", input);
    expect((await calendar.createCalendarEvent("owner-a", input)).replayed).toBe(true);
    const days = await calendar.listCalendar("owner-a", startDate, dateMinusDays(today, -6), "en");
    expect(days.items.filter((item) => item.sourceType === "occurrence")).toHaveLength(4);
    expect((await calendar.listCalendar("owner-b", startDate, dateMinusDays(today, -6), "en")).items).toHaveLength(0);
    const occurrence = await calendar.occurrenceCollection().findOne({ ownerId: "owner-a", seriesId: new ObjectId(event.value.recurrenceId!) });
    expect(occurrence).not.toBeNull();
    await expect(calendar.updateOccurrence("owner-b", occurrence!._id.toHexString(), { status: "cancelled",
      expectedVersion: occurrence!.version, operationId: crypto.randomUUID() })).rejects.toThrow("OCCURRENCE_NOT_FOUND_OR_CONFLICT");
    await calendar.updateOccurrence("owner-a", occurrence!._id.toHexString(), { status: "cancelled",
      expectedVersion: occurrence!.version, operationId: crypto.randomUUID() });
    const changed = await calendar.updateCalendarEvent("owner-a", event.value.id, { ...input,
      recurrence: { ...input.recurrence, frequency: "weekly" as const }, expectedVersion: event.value.version,
      operationId: crypto.randomUUID() });
    expect(changed.value.version).toBe(2);
    expect(await getDb().collection("calendarEvents").countDocuments({ ownerId: "owner-a", title: "Daily review" })).toBe(1);
    expect(await calendar.occurrenceCollection().countDocuments({ ownerId: "owner-a", seriesId: new ObjectId(event.value.recurrenceId!), date: startDate })).toBe(1);
  }, 120000);

  it("rebuilds future calendar dates while preserving earlier titles and their original timezone", async () => {
    const [calendar, { dateMinusDays, localDate }, { resolveLocalDateTime }] = await Promise.all([
      import("../../src/modules/calendar/service"), import("../../src/core/time/local-date"),
      import("../../src/core/time/recurrence"),
    ]);
    const ownerId = "owner-a";
    const today = localDate(new Date(), "Europe/Berlin");
    const startDate = dateMinusDays(today, 2);
    const futureDate = dateMinusDays(today, -1);
    const input = { title: "Original meeting", allDay: false, startDate, endDate: null,
      localTime: "02:30", durationMinutes: 45, timezone: "Europe/Berlin",
      recurrence: { calendar: "gregorian" as const, frequency: "daily" as const, interval: 1,
        weekdays: [], monthEndPolicy: "skip" as const, untilDate: dateMinusDays(today, -12) },
      operationId: crypto.randomUUID() };
    const created = await calendar.createCalendarEvent(ownerId, input);
    const seriesId = new ObjectId(created.value.recurrenceId!);
    const [event, series] = await Promise.all([
      calendar.eventCollection().findOne({ _id: new ObjectId(created.value.id), ownerId }),
      calendar.seriesCollection().findOne({ _id: seriesId, ownerId }),
    ]);
    expect(event && series).toBeTruthy();
    await calendar.materializeSeries(ownerId, event!, series!, startDate, dateMinusDays(today, 1));
    const earlier = await calendar.occurrenceCollection().findOne({ ownerId, seriesId, date: startDate });
    const replaced = await calendar.occurrenceCollection().findOne({ ownerId, seriesId, date: futureDate });
    expect(earlier && replaced).toBeTruthy();
    const changed = await calendar.updateCalendarEvent(ownerId, created.value.id, {
      ...input, title: "Updated meeting", localTime: "04:00", timezone: "Asia/Tehran",
      recurrence: { ...input.recurrence, frequency: "weekly" as const },
      expectedVersion: created.value.version, operationId: crypto.randomUUID(),
    });
    expect(changed.value.version).toBe(2);
    const preserved = await calendar.occurrenceCollection().findOne({ _id: earlier!._id, ownerId });
    expect(preserved).toMatchObject({ titleOverride: "Original meeting", timezone: "Europe/Berlin" });
    expect(await calendar.occurrenceCollection().findOne({ _id: replaced!._id, ownerId })).toBeNull();
    const future = await calendar.occurrenceCollection().find({ ownerId, seriesId,
      date: { $gte: dateMinusDays(today, -2) } }).sort({ date: 1 }).toArray();
    expect(future.map((item) => item.date)).toEqual([
      dateMinusDays(startDate, -7), dateMinusDays(startDate, -14),
    ]);
    expect(future.every((item) => item.timezone === "Asia/Tehran")).toBe(true);
    await expect(calendar.updateCalendarEvent(ownerId, created.value.id, {
      ...input, expectedVersion: created.value.version, operationId: crypto.randomUUID(),
    })).rejects.toThrow("EVENT_NOT_FOUND_OR_CONFLICT");
    const corrected = await calendar.updateOccurrence(ownerId, earlier!._id.toHexString(), {
      localTime: "03:00", expectedVersion: preserved!.version, operationId: crypto.randomUUID(),
    });
    expect(corrected.value.startAt).toBe(resolveLocalDateTime(startDate, "03:00", "Europe/Berlin").instant.toISOString());
    const listed = await calendar.listCalendar(ownerId, startDate, dateMinusDays(today, -12), "en");
    expect(listed.items.find((item) => item.id === earlier!._id.toHexString())?.title).toBe("Original meeting");
    expect(listed.items.filter((item) => item.sourceId === created.value.id && item.date > today)
      .map((item) => item.title)).toEqual(["Updated meeting", "Updated meeting"]);
  }, 120000);

  it("materializes the Berlin spring DST gap at the first valid minute without a duplicate date", async () => {
    const calendar = await import("../../src/modules/calendar/service");
    const ownerId = "owner-a";
    const input = { title: "DST meeting", allDay: false, startDate: "2027-03-27", endDate: null,
      localTime: "02:30", durationMinutes: 30, timezone: "Europe/Berlin",
      recurrence: { calendar: "gregorian" as const, frequency: "daily" as const, interval: 1,
        weekdays: [], monthEndPolicy: "skip" as const, untilDate: "2027-03-29" },
      operationId: crypto.randomUUID() };
    const created = await calendar.createCalendarEvent(ownerId, input);
    const seriesId = new ObjectId(created.value.recurrenceId!);
    const [event, series] = await Promise.all([
      calendar.eventCollection().findOne({ _id: new ObjectId(created.value.id), ownerId }),
      calendar.seriesCollection().findOne({ _id: seriesId, ownerId }),
    ]);
    await calendar.materializeSeries(ownerId, event!, series!, "2027-03-27", "2027-03-29");
    await calendar.materializeSeries(ownerId, event!, series!, "2027-03-27", "2027-03-29");
    const rows = await calendar.occurrenceCollection().find({ ownerId, seriesId }).sort({ date: 1 }).toArray();
    expect(rows.map((item) => [item.date, item.startAt?.toISOString()])).toEqual([
      ["2027-03-27", "2027-03-27T01:30:00.000Z"],
      ["2027-03-28", "2027-03-28T01:00:00.000Z"],
      ["2027-03-29", "2027-03-29T00:30:00.000Z"],
    ]);
  }, 120000);

  it("delivers an owned reminder once and snoozes the same notification", async () => {
    const [reminders, { getDb }, { createGoalWithTask }] = await Promise.all([
      import("../../src/modules/notifications/service"), import("../../src/core/db/client"),
      import("../../src/modules/goals/service"),
    ]);
    const db = getDb();
    const goal = await createGoalWithTask("owner-a", { title: "Reminder target", description: "",
      taskTitle: "Reminder task", operationId: crypto.randomUUID() });
    const dueAt = new Date(Date.now() + 2000).toISOString();
    const operationId = crypto.randomUUID();
    const input = { title: "Do it", message: "A private task", dueAt,
      source: { type: "task" as const, id: goal.taskId }, operationId };
    const first = await reminders.createReminder("owner-a", input);
    expect((await reminders.createReminder("owner-a", input)).replayed).toBe(true);
    await expect(reminders.createReminder("owner-b", { ...input, operationId: crypto.randomUUID() }))
      .rejects.toThrow("SOURCE_NOT_FOUND");
    expect(await reminders.processOneReminder(new Date(Date.now() + 3000))).toBe(true);
    const eventId = `reminder:${first.value.id}`;
    expect(await db.collection("notifications").countDocuments({ ownerId: "owner-a", eventId })).toBe(1);
    const item = await reminders.notificationCollection().findOne({ ownerId: "owner-a", eventId });
    expect(item).not.toBeNull();
    await expect(reminders.notificationAction("owner-b", item!._id.toHexString(), { action: "read",
      expectedVersion: item!.version, operationId: crypto.randomUUID() })).rejects.toThrow("NOTIFICATION_NOT_FOUND_OR_CONFLICT");
    const read = await reminders.notificationAction("owner-a", item!._id.toHexString(), { action: "read",
      expectedVersion: item!.version, operationId: crypto.randomUUID() });
    expect(read.value.readAt).toBeTruthy();
    const snoozedUntil = new Date(Date.now() + 600000).toISOString();
    await reminders.notificationAction("owner-a", item!._id.toHexString(), { action: "snooze",
      snoozedUntil, expectedVersion: read.value.version, operationId: crypto.randomUUID() });
    expect(await db.collection("reminders").findOne({ _id: new ObjectId(first.value.id) }))
      .toMatchObject({ status: "queued" });
    expect(await reminders.processOneReminder(new Date(Date.now() + 600001))).toBe(true);
    expect(await db.collection("notifications").countDocuments({ ownerId: "owner-a", eventId })).toBe(1);
  }, 120000);

  it("keeps exact per-currency balances and counts an atomic transfer only once", async () => {
    const finance = await import("../../src/modules/finance/service");
    const source = await finance.createAccount("owner-a", { name: "Wallet", currency: "IRT",
      openingBalance: "1000", operationId: crypto.randomUUID() });
    const target = await finance.createAccount("owner-a", { name: "Savings", currency: "IRT",
      openingBalance: "0", operationId: crypto.randomUUID() });
    const dollars = await finance.createAccount("owner-a", { name: "Dollar", currency: "USD",
      openingBalance: "1.25", operationId: crypto.randomUUID() });
    const occurredAt = new Date().toISOString();
    const transferId = crypto.randomUUID();
    const transfer = { kind: "transfer" as const, amount: "250", accountId: source.value.id,
      destinationAccountId: target.value.id, category: "transfer", occurredAt, sourceRef: null, operationId: transferId };
    const first = await finance.createTransaction("owner-a", transfer);
    expect((await finance.createTransaction("owner-a", transfer)).replayed).toBe(true);
    expect(first.value.id).toBeTruthy();
    await expect(finance.createTransaction("owner-a", { ...transfer, destinationAccountId: dollars.value.id,
      operationId: crypto.randomUUID() })).rejects.toThrow("CURRENCY_MISMATCH");
    await expect(finance.createTransaction("owner-b", { ...transfer, operationId: crypto.randomUUID() }))
      .rejects.toThrow("ACCOUNT_NOT_FOUND");
    const expense = { kind: "expense" as const, amount: "100", accountId: source.value.id,
      destinationAccountId: null, category: "Food", occurredAt, sourceRef: "shopping:one", operationId: crypto.randomUUID() };
    await expect(finance.createTransaction("owner-a", expense)).rejects.toThrow("DERIVED_TRANSACTION_NOT_ALLOWED");
    await expect(finance.createTransaction("owner-a", { ...expense, sourceRef: null,
      kind: "asset-purchase", operationId: crypto.randomUUID() })).rejects.toThrow("DERIVED_TRANSACTION_NOT_ALLOWED");
    await finance.createTransaction("owner-a", { ...expense, sourceRef: null });
    const overview = await finance.financeOverview("owner-a");
    expect(overview.accounts.find((item) => item.id === source.value.id)?.balance).toBe("650");
    expect(overview.accounts.find((item) => item.id === target.value.id)?.balance).toBe("250");
    expect(overview.accounts.find((item) => item.id === dollars.value.id)?.balance).toBe("1.25");
    const today = localDate(new Date(occurredAt), "Asia/Tehran");
    await finance.saveBudget("owner-a", { category: "Food", currency: "IRT", periodStart: today,
      periodEnd: today, limit: "500", operationId: crypto.randomUUID() });
    expect((await finance.budgetReport("owner-a", today, today))[0].spent).toBe("100");
    expect((await finance.budgetReport("owner-b", today, today))).toHaveLength(0);
  }, 120000);

  it("keeps uploaded bytes private, validates magic bytes and releases deleted quota", async () => {
    const root = await mkdtemp(join(tmpdir(), "lifeos-files-"));
    process.env.PRIVATE_STORAGE_DIR = root;
    try {
      const files = await import("../../src/modules/files/service");
      const { storageAdapter } = await import("../../src/core/storage/adapter");
      const buffer = Buffer.from("%PDF-1.7\nprivate document\n", "utf8");
      const operationId = crypto.randomUUID();
      const input = { filename: "private.pdf", operationId, tags: ["receipt"] };
      const first = await files.uploadFile("owner-a", input, buffer);
      expect((await files.uploadFile("owner-a", input, buffer)).replayed).toBe(true);
      expect(first.value.mime).toBe("application/pdf");
      await expect(files.uploadFile("owner-a", { ...input, operationId: crypto.randomUUID() },
        Buffer.from([0, 1, 2, 3]))).rejects.toThrow("UNSUPPORTED_FILE_TYPE");
      const owned = await files.fileCollection().findOne({ _id: new ObjectId(first.value.id), ownerId: "owner-a" });
      expect(await files.fileCollection().findOne({ _id: new ObjectId(first.value.id), ownerId: "owner-b" })).toBeNull();
      const chunks: Buffer[] = [];
      for await (const chunk of await storageAdapter().get("owner-a", owned!.storageKey, { start: 0, end: 4 }))
        chunks.push(Buffer.from(chunk));
      expect(Buffer.concat(chunks).toString()).toBe("%PDF-");
      await expect(files.deleteFile("owner-b", first.value.id, first.value.version, crypto.randomUUID()))
        .rejects.toThrow("FILE_NOT_FOUND_OR_CONFLICT");
      await files.deleteFile("owner-a", first.value.id, first.value.version, crypto.randomUUID());
      expect(await files.cleanupOneDeletedFile()).toBe(true);
      expect((await import("../../src/core/db/client")).getDb().collection("fileQuota")
        .findOne({ ownerId: "owner-a" })).resolves.toMatchObject({ usedBytes: 0 });
    } finally { delete process.env.PRIVATE_STORAGE_DIR; await rm(root, { recursive: true, force: true }); }
  }, 120000);

  it("keeps saved weather cities private and caches provider responses by coordinates", async () => {
    const weather = await import("../../src/modules/weather/service");
    const previousUsage = process.env.OPEN_METEO_USAGE;
    process.env.OPEN_METEO_USAGE = "noncommercial";
    const requested: string[] = [];
    vi.stubGlobal("fetch", async (input: string | URL | Request) => {
      const url = String(input);
      requested.push(url);
      return Response.json(url.includes("air-quality") ? { timezone: "Asia/Tehran",
        current: { time: 1796835600, us_aqi: 103, pm2_5: 35.3 } } : {
        timezone: "Asia/Tehran", current: { time: 1796835600, temperature_2m: 2.3,
          relative_humidity_2m: 25, weather_code: 0, wind_speed_10m: 11.2 },
        hourly: { time: [1796835600], temperature_2m: [2.3], precipitation_probability: [0] },
        daily: { time: [1796835600], temperature_2m_max: [5], temperature_2m_min: [0],
          weather_code: [0], precipitation_probability_max: [0] },
      });
    });
    try {
      const saved = await weather.saveLocation("owner-a", { name: "Tehran test", country: "Iran", countryCode: "IR",
        latitude: 35.6892, longitude: 51.389, timezone: "Asia/Tehran", operationId: crypto.randomUUID() });
      expect((await weather.savedLocations("owner-b")).some((item) => item.id === saved.value.id)).toBe(false);
      const location = (await weather.savedLocations("owner-a")).find((item) => item.id === saved.value.id)!;
      expect((await weather.forecast(location, "weather")).status).toBe("live");
      expect((await weather.forecast(location, "air")).status).toBe("live");
      expect(requested.some((url) => url.startsWith("https://air-quality-api.open-meteo.com"))).toBe(true);
      expect((await weather.forecast(location, "weather")).status).toBe("cached");
      expect(requested).toHaveLength(2);
    } finally { vi.unstubAllGlobals();
      if (previousUsage === undefined) delete process.env.OPEN_METEO_USAGE;
      else process.env.OPEN_METEO_USAGE = previousUsage; }
  }, 120000);

  it("persists the selected weather city and resets it when that city is removed", async () => {
    const [weather, dashboard, { getDb }] = await Promise.all([
      import("../../src/modules/weather/service"), import("../../src/modules/dashboard/service"),
      import("../../src/core/db/client"),
    ]);
    const ownerId = `weather-default-${crypto.randomUUID()}`;
    const city = await weather.saveLocation(ownerId, { name: "Shiraz", country: "Iran", countryCode: "IR",
      latitude: 29.5918, longitude: 52.5837, timezone: "Asia/Tehran", operationId: crypto.randomUUID() });
    const second = await weather.saveLocation(ownerId, { name: "Tabriz", country: "Iran", countryCode: "IR",
      latitude: 38.0962, longitude: 46.2738, timezone: "Asia/Tehran", operationId: crypto.randomUUID() });
    expect(await weather.defaultWeatherLocationId(ownerId)).toBe("tehran");
    await expect(weather.setDefaultWeatherLocation("owner-b", { locationId: city.value.id,
      operationId: crypto.randomUUID() })).rejects.toThrow("LOCATION_NOT_FOUND");
    const operationId = crypto.randomUUID();
    const selected = await weather.setDefaultWeatherLocation(ownerId, { locationId: city.value.id, operationId });
    expect((await weather.setDefaultWeatherLocation(ownerId, { locationId: city.value.id, operationId })).replayed)
      .toBe(true);
    expect(selected.value.defaultLocationId).toBe(city.value.id);
    expect(await weather.defaultWeatherLocationId(ownerId)).toBe(city.value.id);
    await getDb().collection("weatherCache").updateOne({ provider: "open-meteo",
      geohash: "29.592,52.584,Asia/Tehran", units: "weather" }, {
      $set: { payload: { current: { temperature_2m: 24 } }, fetchedAt: new Date(),
        sourceTimestamp: new Date(), updatedAt: new Date(), expiresAt: new Date(Date.now() + 3600000) },
      $setOnInsert: { _id: new ObjectId(), createdAt: new Date(), schemaVersion: 1 },
    }, { upsert: true });
    expect((await dashboard.widgetData(ownerId, "weather")).lines).toEqual(["Shiraz: 24 °C"]);
    await weather.changeLocation(ownerId, second.value.id, { action: "up", expectedVersion: second.value.version,
      operationId: crypto.randomUUID() });
    expect((await weather.savedLocations(ownerId)).map((item) => item.id))
      .toEqual(["tehran", second.value.id, city.value.id]);
    const current = (await weather.savedLocations(ownerId)).find((item) => item.id === city.value.id)!;
    await weather.changeLocation(ownerId, city.value.id, { action: "delete", expectedVersion: current.version,
      operationId: crypto.randomUUID() });
    expect(await weather.defaultWeatherLocationId(ownerId)).toBe("tehran");
    expect((await weather.savedLocations(ownerId)).some((item) => item.id === second.value.id)).toBe(true);
  }, 120000);

  it("records a shopping purchase and its expense atomically without duplicate taps", async () => {
    const [shopping, finance, { getDb }] = await Promise.all([
      import("../../src/modules/shopping/service"), import("../../src/modules/finance/service"),
      import("../../src/core/db/client"),
    ]);
    const list = await shopping.createList("owner-a", { title: "Groceries", currency: "IRT",
      operationId: crypto.randomUUID() });
    const item = await shopping.createItem("owner-a", list.value.id, { title: "Bread", quantity: "2",
      unit: "piece", estimate: "50", priority: "normal", operationId: crypto.randomUUID() });
    const wallet = (await finance.financeOverview("owner-a")).accounts.find((value) => value.currency === "IRT")!;
    await expect(shopping.buyItem("owner-b", item.value.id, { actual: "45", accountId: wallet.id,
      expectedVersion: item.value.version, operationId: crypto.randomUUID() })).rejects.toThrow("ITEM_NOT_FOUND");
    const operationId = crypto.randomUUID();
    const input = { actual: "45", accountId: wallet.id, expectedVersion: item.value.version, operationId };
    const bought = await shopping.buyItem("owner-a", item.value.id, input);
    expect((await shopping.buyItem("owner-a", item.value.id, input)).replayed).toBe(true);
    expect(bought.value.transactionId).toBeTruthy();
    expect(await getDb().collection("financialTransactions").countDocuments({ ownerId: "owner-a",
      sourceRef: `shopping:${item.value.id}` })).toBe(1);
    await expect(shopping.undoUnpaidItem("owner-a", item.value.id, bought.value.version,
      crypto.randomUUID())).rejects.toThrow("FINANCIAL_CORRECTION_REQUIRED");
    expect((await shopping.shoppingOverview("owner-b")).lists).toHaveLength(0);
  }, 120000);

  it("corrects a source-owned purchase with one balanced audit trail and permits repurchase", async () => {
    const [shopping, finance, { getDb }] = await Promise.all([
      import("../../src/modules/shopping/service"), import("../../src/modules/finance/service"),
      import("../../src/core/db/client"),
    ]);
    const ownerId = `shopping-correction-${crypto.randomUUID()}`;
    const [first, second] = await Promise.all([
      finance.createAccount(ownerId, { name: "First wallet", currency: "IRT", openingBalance: "1000",
        operationId: crypto.randomUUID() }),
      finance.createAccount(ownerId, { name: "Second wallet", currency: "IRT", openingBalance: "500",
        operationId: crypto.randomUUID() }),
    ]);
    const today = localDate(new Date(), "Asia/Tehran");
    await finance.saveBudget(ownerId, { category: "Shopping", currency: "IRT", periodStart: today,
      periodEnd: today, limit: "150", operationId: crypto.randomUUID() });
    const list = await shopping.createList(ownerId, { title: "Groceries", currency: "IRT",
      operationId: crypto.randomUUID() });
    const item = await shopping.createItem(ownerId, list.value.id, { title: "Rice", quantity: "1",
      unit: "bag", estimate: "200", priority: "normal", operationId: crypto.randomUUID() });
    const bought = await shopping.buyItem(ownerId, item.value.id, { actual: "200", accountId: first.value.id,
      expectedVersion: item.value.version, operationId: crypto.randomUUID() });
    expect(await finance.accountBalance(ownerId, (await finance.accountOwned(ownerId, first.value.id))!)).toBe("800");
    await expect(shopping.correctBoughtItem("owner-b", item.value.id, { action: "adjust", actual: "80",
      accountId: second.value.id, reason: "Wrong account", expectedVersion: bought.value.version,
      operationId: crypto.randomUUID() })).rejects.toThrow("ITEM_NOT_FOUND_OR_CONFLICT");
    const wrongAccount = await finance.createAccount("owner-b", { name: "Private wallet", currency: "IRT",
      openingBalance: "0", operationId: crypto.randomUUID() });
    await expect(shopping.correctBoughtItem(ownerId, item.value.id, { action: "adjust", actual: "80",
      accountId: wrongAccount.value.id, reason: "Wrong account", expectedVersion: bought.value.version,
      operationId: crypto.randomUUID() })).rejects.toThrow("ACCOUNT_CURRENCY_MISMATCH");
    const correctionId = crypto.randomUUID();
    const correction = { action: "adjust", actual: "80", accountId: second.value.id,
      reason: "Wrong account", expectedVersion: bought.value.version, operationId: correctionId };
    const adjusted = await shopping.correctBoughtItem(ownerId, item.value.id, correction);
    expect((await shopping.correctBoughtItem(ownerId, item.value.id, correction)).replayed).toBe(true);
    expect(adjusted.value.purchaseAccountId).toBe(second.value.id);
    expect(await finance.accountBalance(ownerId, (await finance.accountOwned(ownerId, first.value.id))!)).toBe("1000");
    expect(await finance.accountBalance(ownerId, (await finance.accountOwned(ownerId, second.value.id))!)).toBe("420");
    expect((await finance.budgetReport(ownerId, today, today))[0].spent).toBe("80");
    const original = await getDb().collection("financialTransactions").findOne({ _id: new ObjectId(bought.value.transactionId!) });
    expect(original?.reversalReason).toBe("Wrong account");
    expect(original?.reversedAt).toBeInstanceOf(Date);
    expect(await getDb().collection("financialTransactions").countDocuments({ ownerId,
      reversalRef: new ObjectId(bought.value.transactionId!) })).toBe(1);
    expect(await getDb().collection("shoppingCorrections").countDocuments({ ownerId, itemId: new ObjectId(item.value.id) })).toBe(1);
    const undone = await shopping.correctBoughtItem(ownerId, item.value.id, { action: "undoPurchase",
      reason: "Returned the item", expectedVersion: adjusted.value.version, operationId: crypto.randomUUID() });
    expect(undone.value.status).toBe("needed");
    expect(undone.value.transactionId).toBeNull();
    expect(await finance.accountBalance(ownerId, (await finance.accountOwned(ownerId, second.value.id))!)).toBe("500");
    expect((await finance.budgetReport(ownerId, today, today))[0].spent).toBe("0");
    const rebought = await shopping.buyItem(ownerId, item.value.id, { actual: "90", accountId: first.value.id,
      expectedVersion: undone.value.version, operationId: crypto.randomUUID() });
    expect(rebought.value.transactionId).toBeTruthy();
    expect(await finance.accountBalance(ownerId, (await finance.accountOwned(ownerId, first.value.id))!)).toBe("910");
    expect(await getDb().collection("financialTransactions").countDocuments({ ownerId, kind: "expense",
      reversedAt: { $exists: false } })).toBe(1);
  }, 120000);

  it("attaches one owned receipt to a purchase and preserves its finance and file links through correction", async () => {
    const [shopping, finance, files, links] = await Promise.all([
      import("../../src/modules/shopping/service"), import("../../src/modules/finance/service"),
      import("../../src/modules/files/service"), import("../../src/core/relations/service"),
    ]);
    const { default: sharp } = await import("sharp");
    const root = await mkdtemp(join(tmpdir(), "lifeos-shopping-receipt-"));
    process.env.PRIVATE_STORAGE_DIR = root;
    const ownerId = `shopping-receipt-${crypto.randomUUID()}`;
    try {
      const account = await finance.createAccount(ownerId, { name: "Receipt wallet", currency: "IRT",
        openingBalance: "1000", operationId: crypto.randomUUID() });
      const list = await shopping.createList(ownerId, { title: "Groceries", currency: "IRT",
        operationId: crypto.randomUUID() });
      const item = await shopping.createItem(ownerId, list.value.id, { title: "Tea", quantity: "1",
        unit: "box", estimate: "100", priority: "normal", operationId: crypto.randomUUID() });
      const bought = await shopping.buyItem(ownerId, item.value.id, { actual: "100", accountId: account.value.id,
        expectedVersion: item.value.version, operationId: crypto.randomUUID() });
      const png = await sharp({ create: { width: 8, height: 8, channels: 3,
        background: "#203050" } }).png().toBuffer();
      const receipt = await files.uploadFile(ownerId, { filename: "receipt.png", tags: [],
        operationId: crypto.randomUUID() }, png);
      const foreign = await files.uploadFile("owner-b", { filename: "other-receipt.png", tags: [],
        operationId: crypto.randomUUID() }, png);
      await expect(shopping.attachReceipt(ownerId, item.value.id, { fileId: foreign.value.id,
        expectedVersion: bought.value.version, operationId: crypto.randomUUID() }))
        .rejects.toThrow("RECEIPT_FILE_NOT_FOUND");
      const operationId = crypto.randomUUID();
      const input = { fileId: receipt.value.id, expectedVersion: bought.value.version, operationId };
      const attached = await shopping.attachReceipt(ownerId, item.value.id, input);
      expect((await shopping.attachReceipt(ownerId, item.value.id, input)).replayed).toBe(true);
      expect(attached.value.receiptFileId).toBe(receipt.value.id);
      await expect(shopping.attachReceipt("owner-b", item.value.id, { ...input,
        operationId: crypto.randomUUID() })).rejects.toThrow("ITEM_NOT_FOUND_OR_CONFLICT");
      const fileLinks = await links.listLinks(ownerId, { type: "file", id: receipt.value.id }, "en");
      expect(fileLinks?.some((link) => link.other.type === "shoppingItem" && link.other.id === item.value.id &&
        link.href === `/en/shopping#shopping-item-${item.value.id}`)).toBe(true);
      expect(fileLinks?.some((link) => link.other.type === "transaction" &&
        link.other.id === bought.value.transactionId)).toBe(true);
      expect(fileLinks?.every((link) => link.managed)).toBe(true);
      expect(await links.removeLink(ownerId, fileLinks![0].id, fileLinks![0].version)).toBe(false);
      expect((await finance.financeOverview(ownerId)).transactions.find((transaction) =>
        transaction.id === bought.value.transactionId)?.receiptFileId).toBe(receipt.value.id);
      await expect(files.deleteFile(ownerId, receipt.value.id, receipt.value.version,
        crypto.randomUUID())).rejects.toThrow("FILE_IN_USE");
      const adjusted = await shopping.correctBoughtItem(ownerId, item.value.id, { action: "adjust",
        actual: "80", accountId: account.value.id, reason: "Price was wrong",
        expectedVersion: attached.value.version, operationId: crypto.randomUUID() });
      expect(adjusted.value.receiptFileId).toBe(receipt.value.id);
      expect((await finance.financeOverview(ownerId)).transactions.find((transaction) =>
        transaction.id === adjusted.value.transactionId)?.receiptFileId).toBe(receipt.value.id);
      expect((await links.listLinks(ownerId, { type: "file", id: receipt.value.id }, "en"))?.some((link) =>
        link.other.type === "transaction" && link.other.id === adjusted.value.transactionId)).toBe(true);
      const undone = await shopping.correctBoughtItem(ownerId, item.value.id, { action: "undoPurchase",
        reason: "Returned the item", expectedVersion: adjusted.value.version, operationId: crypto.randomUUID() });
      expect(undone.value.receiptFileId).toBeNull();
    } finally {
      delete process.env.PRIVATE_STORAGE_DIR;
      await rm(root, { recursive: true, force: true });
    }
  }, 120000);

  it("keeps personal themes owned, idempotent and resets an active deleted theme", async () => {
    const [{ themes }, preferences] = await Promise.all([
      import("../../src/design/themes"), import("../../src/design/preferences"),
    ]);
    const operationId = crypto.randomUUID();
    const input = { name: "My midnight", baseThemeId: "midnight-blue" as const,
      tokens: themes["midnight-blue"].tokens, operationId };
    const saved = await preferences.saveTheme("owner-a", input);
    expect((await preferences.saveTheme("owner-a", input)).replayed).toBe(true);
    expect((await preferences.listThemes("owner-b"))).toHaveLength(0);
    await expect(preferences.activateTheme("owner-b", saved.value.id, crypto.randomUUID()))
      .rejects.toThrow("THEME_NOT_FOUND");
    await preferences.activateTheme("owner-a", saved.value.id, crypto.randomUUID());
    expect((await preferences.getPreferences("owner-a")).activeThemeId).toBe(saved.value.id);
    await preferences.deleteTheme("owner-a", saved.value.id, crypto.randomUUID());
    expect((await preferences.listThemes("owner-a"))).toHaveLength(0);
    expect((await preferences.getPreferences("owner-a")).activeThemeId).toBe("obsidian");
  }, 120000);

  it("keeps personal theme backgrounds private and prevents deleting an image still in use", async () => {
    const root = await mkdtemp(join(tmpdir(), "lifeos-theme-images-"));
    process.env.PRIVATE_STORAGE_DIR = root;
    try {
      const [sharp, files, preferences, { themes }] = await Promise.all([
        import("sharp"), import("../../src/modules/files/service"),
        import("../../src/design/preferences"), import("../../src/design/themes"),
      ]);
      const image = await sharp.default({ create: { width: 16, height: 16, channels: 3,
        background: "#203050" } }).png().toBuffer();
      const file = await files.uploadFile("owner-a", { filename: "my-wallpaper.png", tags: [],
        operationId: crypto.randomUUID() }, image);
      const base = { name: "Private image", baseThemeId: "obsidian" as const,
        tokens: themes.obsidian.tokens, backgroundFileId: file.value.id };
      await expect(preferences.saveTheme("owner-b", { ...base,
        operationId: crypto.randomUUID() })).rejects.toThrow("BACKGROUND_FILE_NOT_FOUND");
      const saved = await preferences.saveTheme("owner-a", { ...base, operationId: crypto.randomUUID() });
      await preferences.activateTheme("owner-a", saved.value.id, crypto.randomUUID());
      expect((await preferences.getActiveAppearance("owner-a")).backgroundFileId).toBe(file.value.id);
      await expect(files.deleteFile("owner-a", file.value.id, file.value.version,
        crypto.randomUUID())).rejects.toThrow("FILE_IN_USE");
      await preferences.deleteTheme("owner-a", saved.value.id, crypto.randomUUID());
      await files.deleteFile("owner-a", file.value.id, file.value.version, crypto.randomUUID());
    } finally { delete process.env.PRIVATE_STORAGE_DIR; await rm(root, { recursive: true, force: true }); }
  }, 120000);

  it("calculates weighted-average asset cost exactly and rejects overselling", async () => {
    const [trades, finance, { getDb }] = await Promise.all([
      import("../../src/modules/trades/service"), import("../../src/modules/finance/service"),
      import("../../src/core/db/client"),
    ]);
    const wallet = (await finance.financeOverview("owner-a")).accounts.find((value) => value.currency === "IRT")!;
    const asset = await trades.createInstrument("owner-a", { symbol: "GOLD_TEST", name: "Test gold",
      unit: "gram", currency: "IRT", precision: 3, operationId: crypto.randomUUID() });
    const base = { instrumentId: asset.value.id, accountId: wallet.id, referencePrice: null,
      counterparty: null, occurredAt: new Date().toISOString() };
    const buy1 = { ...base, side: "buy" as const, quantity: "2", executedPrice: "100", fee: "10",
      operationId: crypto.randomUUID() };
    const first = await trades.recordTrade("owner-a", buy1);
    expect((await trades.recordTrade("owner-a", buy1)).replayed).toBe(true);
    await trades.recordTrade("owner-a", { ...base, side: "buy", quantity: "1", executedPrice: "120",
      fee: "0", operationId: crypto.randomUUID() });
    await expect(trades.recordTrade("owner-b", { ...buy1, operationId: crypto.randomUUID() }))
      .rejects.toThrow("INSTRUMENT_NOT_FOUND");
    await expect(trades.recordTrade("owner-a", { ...base, side: "sell", quantity: "4", executedPrice: "150",
      fee: "0", operationId: crypto.randomUUID() })).rejects.toThrow("INSUFFICIENT_HOLDINGS");
    await trades.recordTrade("owner-a", { ...base, side: "sell", quantity: "1", executedPrice: "150",
      referencePrice: "160", fee: "5", operationId: crypto.randomUUID() });
    const position = (await trades.tradesOverview("owner-a")).instruments.find((item) => item.id === asset.value.id)!.position;
    expect(position.quantity).toBe("2");
    expect(position.averageCost).toBe("110");
    expect(position.realized).toBe("35");
    expect(position.unrealized).toBe("100");
    expect(await getDb().collection("financialTransactions").countDocuments({ ownerId: "owner-a",
      sourceRef: `trade:${first.value.id}` })).toBe(1);
  }, 120000);

  it("corrects an old trade atomically and rejects a correction that would oversell later", async () => {
    const [trades, finance, { getDb }] = await Promise.all([
      import("../../src/modules/trades/service"), import("../../src/modules/finance/service"),
      import("../../src/core/db/client"),
    ]);
    const ownerId = `trade-correction-${crypto.randomUUID()}`;
    const account = await finance.createAccount(ownerId, { name: "Trade wallet", currency: "IRT",
      openingBalance: "10000", operationId: crypto.randomUUID() });
    const instrument = await trades.createInstrument(ownerId, { symbol: `AU${crypto.randomUUID().slice(0, 6)}`,
      name: "Gold grams", unit: "gram", currency: "IRT", precision: 3,
      operationId: crypto.randomUUID() });
    const occurredAt = new Date().toISOString();
    const base = { instrumentId: instrument.value.id, accountId: account.value.id,
      referencePrice: null, counterparty: null, occurredAt, settlementDueAt: null };
    const first = await trades.recordTrade(ownerId, { ...base, side: "buy", quantity: "2",
      executedPrice: "100", fee: "10", operationId: crypto.randomUUID() });
    await trades.recordTrade(ownerId, { ...base, side: "buy", quantity: "1",
      executedPrice: "120", fee: "0", operationId: crypto.randomUUID() });
    await trades.recordTrade(ownerId, { ...base, side: "sell", quantity: "1",
      executedPrice: "150", fee: "5", operationId: crypto.randomUUID() });
    expect(await finance.accountBalance(ownerId, (await finance.accountOwned(ownerId, account.value.id))!)).toBe("9815");
    const correction = { accountId: account.value.id, side: "buy", quantity: "1",
      executedPrice: "100", referencePrice: null, fee: "10", counterparty: null,
      occurredAt, settlementDueAt: null, reason: "Quantity was one gram",
      expectedVersion: first.value.version, operationId: crypto.randomUUID() };
    await expect(trades.correctTrade("owner-b", first.value.id, correction))
      .rejects.toThrow("TRADE_NOT_FOUND_OR_CONFLICT");
    await expect(trades.correctTrade(ownerId, first.value.id, { ...correction, side: "sell",
      operationId: crypto.randomUUID() })).rejects.toThrow("INSUFFICIENT_HOLDINGS");
    expect(await finance.accountBalance(ownerId, (await finance.accountOwned(ownerId, account.value.id))!)).toBe("9815");
    const corrected = await trades.correctTrade(ownerId, first.value.id, correction);
    expect((await trades.correctTrade(ownerId, first.value.id, correction)).replayed).toBe(true);
    await expect(trades.correctTrade(ownerId, first.value.id, { ...correction,
      operationId: crypto.randomUUID() })).rejects.toThrow("TRADE_NOT_FOUND_OR_CONFLICT");
    expect(corrected.value.id).toBe(first.value.id);
    expect(corrected.value.transactionId).not.toBe(first.value.transactionId);
    expect(await finance.accountBalance(ownerId, (await finance.accountOwned(ownerId, account.value.id))!)).toBe("9915");
    const position = (await trades.tradesOverview(ownerId)).instruments[0].position;
    expect(position.quantity).toBe("1");
    expect(position.averageCost).toBe("115");
    expect(position.realized).toBe("30");
    const oldTransaction = await getDb().collection("financialTransactions")
      .findOne({ _id: new ObjectId(first.value.transactionId!) });
    expect(oldTransaction?.reversalReason).toBe("Quantity was one gram");
    expect(oldTransaction?.reversedAt).toBeInstanceOf(Date);
    expect(await getDb().collection("financialTransactions").countDocuments({ ownerId,
      sourceRef: `trade:${first.value.id}:v2` })).toBe(1);
    expect(await getDb().collection("tradeCorrections").countDocuments({ ownerId,
      tradeId: new ObjectId(first.value.id) })).toBe(1);
  }, 120000);

  it("settles a deferred trade in parts and rebases its cash entries after correction", async () => {
    const [trades, finance, { getDb }] = await Promise.all([
      import("../../src/modules/trades/service"), import("../../src/modules/finance/service"),
      import("../../src/core/db/client"),
    ]);
    const ownerId = `trade-settlement-${crypto.randomUUID()}`;
    const account = await finance.createAccount(ownerId, { name: "Settlement wallet", currency: "IRT",
      openingBalance: "1000", operationId: crypto.randomUUID() });
    const instrument = await trades.createInstrument(ownerId, { symbol: "PARTIAL_AU", name: "Gold grams",
      unit: "gram", currency: "IRT", precision: 3, operationId: crypto.randomUUID() });
    const base = { instrumentId: instrument.value.id, accountId: account.value.id, side: "buy",
      quantity: "3", executedPrice: "100", referencePrice: null, fee: "0", counterparty: null,
      occurredAt: new Date().toISOString(), settlementDueAt: new Date(Date.now() + 86400000).toISOString(),
      settlementMode: "manual" as const };
    const created = await trades.recordTrade(ownerId, { ...base, operationId: crypto.randomUUID() });
    expect(created.value).toMatchObject({ transactionId: null, totalCash: "300", settledAmount: "0",
      remainingCash: "300" });
    expect((await trades.tradesOverview(ownerId)).instruments[0].position.quantity).toBe("3");
    const balance = async () => finance.accountBalance(ownerId,
      (await finance.accountOwned(ownerId, account.value.id))!);
    expect(await balance()).toBe("1000");
    await expect(trades.settleTrade("owner-b", created.value.id, { amount: "100",
      expectedVersion: created.value.version, operationId: crypto.randomUUID() }))
      .rejects.toThrow("TRADE_NOT_FOUND_OR_CONFLICT");
    const firstInput = { amount: "100", expectedVersion: created.value.version,
      operationId: crypto.randomUUID() };
    const first = await trades.settleTrade(ownerId, created.value.id, firstInput);
    expect((await trades.settleTrade(ownerId, created.value.id, firstInput)).replayed).toBe(true);
    expect(first.value).toMatchObject({ settledAmount: "100", remainingCash: "200" });
    const second = await trades.settleTrade(ownerId, created.value.id, { amount: "50",
      expectedVersion: first.value.version, operationId: crypto.randomUUID() });
    expect(second.value).toMatchObject({ settledAmount: "150", remainingCash: "150" });
    await expect(trades.settleTrade(ownerId, created.value.id, { amount: "151",
      expectedVersion: second.value.version, operationId: crypto.randomUUID() }))
      .rejects.toThrow("SETTLEMENT_EXCEEDS_REMAINING");
    expect(await balance()).toBe("850");
    const correction = { ...base, executedPrice: "120", reason: "Actual price was higher",
      expectedVersion: second.value.version, operationId: crypto.randomUUID() };
    await expect(trades.correctTrade(ownerId, created.value.id, { ...correction, executedPrice: "40",
      operationId: crypto.randomUUID() })).rejects.toThrow("SETTLEMENT_EXCEEDS_TOTAL");
    const corrected = await trades.correctTrade(ownerId, created.value.id, correction);
    expect(corrected.value).toMatchObject({ totalCash: "360", settledAmount: "150",
      remainingCash: "210" });
    expect(await balance()).toBe("850");
    expect((await trades.tradesOverview(ownerId)).instruments[0].position.cost).toBe("360");
    const final = await trades.settleTrade(ownerId, created.value.id, { amount: "210",
      expectedVersion: corrected.value.version, operationId: crypto.randomUUID() });
    expect(final.value).toMatchObject({ totalCash: "360", settledAmount: "360", remainingCash: "0" });
    expect(await balance()).toBe("640");
    const active = await getDb().collection<{ amount: Decimal128 }>("financialTransactions")
      .find({ ownerId, kind: "asset-purchase", reversedAt: { $exists: false } }).toArray();
    expect(active.map((item) => item.amount.toString()).sort()).toEqual(["100", "210", "50"]);
    expect(await getDb().collection("automationEvents").countDocuments({ ownerId,
      sourceRef: `trade:${created.value.id}` })).toBe(4);
  }, 120000);

  it("allows only one settlement for a trade version under concurrent requests", async () => {
    const [trades, finance, { getDb }] = await Promise.all([
      import("../../src/modules/trades/service"), import("../../src/modules/finance/service"),
      import("../../src/core/db/client"),
    ]);
    const ownerId = `trade-settlement-race-${crypto.randomUUID()}`;
    const account = await finance.createAccount(ownerId, { name: "Race wallet", currency: "IRT",
      openingBalance: "1000", operationId: crypto.randomUUID() });
    const instrument = await trades.createInstrument(ownerId, { symbol: "RACE_AU", name: "Race gold",
      unit: "gram", currency: "IRT", precision: 3, operationId: crypto.randomUUID() });
    const trade = await trades.recordTrade(ownerId, { instrumentId: instrument.value.id,
      accountId: account.value.id, side: "buy", quantity: "1", executedPrice: "100",
      referencePrice: null, fee: "0", counterparty: null, occurredAt: new Date().toISOString(),
      settlementDueAt: null, settlementMode: "manual", operationId: crypto.randomUUID() });
    const results = await Promise.allSettled(["60", "70"].map((amount) =>
      trades.settleTrade(ownerId, trade.value.id, { amount, expectedVersion: trade.value.version,
        operationId: crypto.randomUUID() })));
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
    const updated = (await trades.tradesOverview(ownerId)).trades.find((item) => item.id === trade.value.id)!;
    expect(updated.settlements).toHaveLength(1);
    expect(["60", "70"]).toContain(updated.settledAmount);
    expect(updated.remainingCash).toBe(updated.settledAmount === "60" ? "40" : "30");
    const active = await getDb().collection("financialTransactions").countDocuments({ ownerId,
      kind: "asset-purchase", reversedAt: { $exists: false } });
    expect(active).toBe(1);
    const balance = await finance.accountBalance(ownerId,
      (await finance.accountOwned(ownerId, account.value.id))!);
    expect(balance).toBe(updated.settledAmount === "60" ? "940" : "930");
  }, 120000);

  it("keeps a trade receipt linked across a correction without a due event for a settled trade", async () => {
    const [trades, finance, files, links, { getDb }] = await Promise.all([
      import("../../src/modules/trades/service"), import("../../src/modules/finance/service"),
      import("../../src/modules/files/service"), import("../../src/core/relations/service"),
      import("../../src/core/db/client"),
    ]);
    const { default: sharp } = await import("sharp");
    const root = await mkdtemp(join(tmpdir(), "lifeos-trade-receipt-"));
    process.env.PRIVATE_STORAGE_DIR = root;
    const ownerId = `trade-receipt-${crypto.randomUUID()}`;
    try {
      const account = await finance.createAccount(ownerId, { name: "Receipt wallet", currency: "IRT",
        openingBalance: "1000", operationId: crypto.randomUUID() });
      const instrument = await trades.createInstrument(ownerId, { symbol: "TRADE_RECEIPT", name: "Gold",
        unit: "gram", currency: "IRT", precision: 3, operationId: crypto.randomUUID() });
      const settlementDueAt = new Date(Date.now() + 86400000).toISOString();
      const base = { instrumentId: instrument.value.id, accountId: account.value.id, side: "buy",
        quantity: "1", executedPrice: "100", referencePrice: null, fee: "0", counterparty: null,
        occurredAt: new Date().toISOString(), settlementDueAt, operationId: crypto.randomUUID() };
      const trade = await trades.recordTrade(ownerId, base);
      const png = await sharp({ create: { width: 8, height: 8, channels: 3,
        background: "#203050" } }).png().toBuffer();
      const file = await files.uploadFile(ownerId, { filename: "trade-receipt.png", tags: [],
        operationId: crypto.randomUUID() }, png);
      await expect(trades.attachTradeReceipt("owner-b", trade.value.id, { fileId: file.value.id,
        expectedVersion: trade.value.version, operationId: crypto.randomUUID() }))
        .rejects.toThrow("TRADE_NOT_FOUND_OR_CONFLICT");
      const input = { fileId: file.value.id, expectedVersion: trade.value.version,
        operationId: crypto.randomUUID() };
      const attached = await trades.attachTradeReceipt(ownerId, trade.value.id, input);
      expect((await trades.attachTradeReceipt(ownerId, trade.value.id, input)).replayed).toBe(true);
      expect(attached.value.receiptFileId).toBe(file.value.id);
      expect(await getDb().collection("automationEvents").countDocuments({ ownerId,
        sourceRef: `trade:${trade.value.id}` })).toBe(0);
      const linked = await links.listLinks(ownerId, { type: "file", id: file.value.id }, "en");
      expect(linked?.some((link) => link.other.type === "trade" && link.other.id === trade.value.id &&
        link.href === `/en/assets#trade-${trade.value.id}`)).toBe(true);
      expect(linked?.some((link) => link.other.type === "transaction" &&
        link.other.id === trade.value.transactionId)).toBe(true);
      expect(linked?.every((link) => link.managed)).toBe(true);
      await expect(files.deleteFile(ownerId, file.value.id, file.value.version,
        crypto.randomUUID())).rejects.toThrow("FILE_IN_USE");
      const corrected = await trades.correctTrade(ownerId, trade.value.id, { ...base,
        executedPrice: "120", reason: "Actual price was higher",
        expectedVersion: attached.value.version, operationId: crypto.randomUUID() });
      expect(corrected.value.receiptFileId).toBe(file.value.id);
      const financeView = await finance.financeOverview(ownerId);
      expect(financeView.transactions.find((transaction) =>
        transaction.id === corrected.value.transactionId)?.receiptFileId).toBe(file.value.id);
      expect(financeView.transactions.find((transaction) =>
        transaction.id === trade.value.transactionId)?.receiptFileId).toBeNull();
      expect((await links.listLinks(ownerId, { type: "file", id: file.value.id }, "en"))?.some((link) =>
        link.other.type === "transaction" && link.other.id === corrected.value.transactionId)).toBe(true);
      expect(await getDb().collection("automationEvents").countDocuments({ ownerId,
        sourceRef: `trade:${trade.value.id}` })).toBe(0);
    } finally { delete process.env.PRIVATE_STORAGE_DIR;
      await rm(root, { recursive: true, force: true }); }
  }, 120000);

  it("keeps a partial obligation payment, reminder and cash entry consistent", async () => {
    const [obligations, finance, { getDb }] = await Promise.all([
      import("../../src/modules/obligations/service"), import("../../src/modules/finance/service"),
      import("../../src/core/db/client"),
    ]);
    const wallet = (await finance.financeOverview("owner-a")).accounts.find((value) => value.currency === "IRT")!;
    const created = await obligations.createObligation("owner-a", { kind: "bill", title: "Electricity",
      currency: "IRT", amount: "100", counterparty: "Utility", firstDueDate: "2026-12-15",
      frequency: "once", calendar: "gregorian", monthEndPolicy: "last-day", untilDate: null,
      operationId: crypto.randomUUID() });
    expect((await obligations.obligationsOverview("owner-b")).obligations).toHaveLength(0);
    const firstOccurrence = (await obligations.obligationsOverview("owner-a")).occurrences
      .find((item) => item.obligationId === created.value.id)!;
    await expect(obligations.payOccurrence("owner-b", firstOccurrence.id, { amount: "40", accountId: wallet.id,
      expectedVersion: firstOccurrence.version, operationId: crypto.randomUUID() }))
      .rejects.toThrow("OCCURRENCE_NOT_FOUND_OR_CONFLICT");
    const operationId = crypto.randomUUID();
    const input = { amount: "40", accountId: wallet.id, expectedVersion: firstOccurrence.version, operationId };
    const part = await obligations.payOccurrence("owner-a", firstOccurrence.id, input);
    expect((await obligations.payOccurrence("owner-a", firstOccurrence.id, input)).replayed).toBe(true);
    expect(part.value.occurrence.remaining).toBe("60");
    expect((await getDb().collection("reminders").findOne({ ownerId: "owner-a",
      sourceRef: `obligation:${firstOccurrence.id}` }))?.status).toBe("queued");
    expect((await getDb().collection("reminders").findOne({ ownerId: "owner-a",
      sourceRef: `obligation:${firstOccurrence.id}` }))?.message).toBe("60 IRT");
    const full = await obligations.payOccurrence("owner-a", firstOccurrence.id, { amount: "60", accountId: wallet.id,
      expectedVersion: part.value.occurrence.version, operationId: crypto.randomUUID() });
    expect(full.value.occurrence.status).toBe("paid");
    expect((await getDb().collection("reminders").findOne({ ownerId: "owner-a",
      sourceRef: `obligation:${firstOccurrence.id}` }))?.status).toBe("cancelled");
    expect(await getDb().collection("payments").countDocuments({ ownerId: "owner-a",
      occurrenceId: new ObjectId(firstOccurrence.id) })).toBe(2);
    expect(await getDb().collection("financialTransactions").countDocuments({ ownerId: "owner-a",
      category: "Electricity", kind: "expense" })).toBe(2);
    const monthly = await obligations.createObligation("owner-a", { kind: "subscription", title: "Month end",
      currency: "IRT", amount: "10", counterparty: null, firstDueDate: "2026-01-31",
      frequency: "monthly", calendar: "gregorian", monthEndPolicy: "last-day", untilDate: "2026-04-30",
      operationId: crypto.randomUUID() });
    const dates = (await obligations.obligationsOverview("owner-a")).occurrences
      .filter((item) => item.obligationId === monthly.value.id).map((item) => item.dueDate);
    expect(dates).toContain("2026-02-28");
    expect(dates).toContain("2026-03-31");
  }, 120000);

  it("renews a bounded monthly obligation without recreating paid due dates or reminders", async () => {
    const [obligations, finance, { getDb }] = await Promise.all([
      import("../../src/modules/obligations/service"), import("../../src/modules/finance/service"),
      import("../../src/core/db/client"),
    ]);
    const ownerId = `obligation-renew-${crypto.randomUUID()}`;
    const account = await finance.createAccount(ownerId, { name: "Renewal wallet", currency: "IRT",
      openingBalance: "1000", operationId: crypto.randomUUID() });
    const obligation = await obligations.createObligation(ownerId, { kind: "subscription",
      title: "Monthly service", currency: "IRT", amount: "10", counterparty: null,
      firstDueDate: "2026-01-31", frequency: "monthly", calendar: "gregorian",
      monthEndPolicy: "last-day", untilDate: "2026-02-28", operationId: crypto.randomUUID() });
    let rows = (await obligations.obligationsOverview(ownerId)).occurrences
      .filter((item) => item.obligationId === obligation.value.id);
    expect(rows.map((item) => item.dueDate)).toEqual(["2026-01-31", "2026-02-28"]);
    const february = rows.find((item) => item.dueDate === "2026-02-28")!;
    await obligations.payOccurrence(ownerId, february.id, { amount: "4", accountId: account.value.id,
      expectedVersion: february.version, operationId: crypto.randomUUID() });
    const renewal = { action: "renew", untilDate: "2026-04-30",
      expectedVersion: obligation.value.version, operationId: crypto.randomUUID() };
    await expect(obligations.changeObligation("owner-b", obligation.value.id, renewal))
      .rejects.toThrow("OBLIGATION_NOT_FOUND_OR_CONFLICT");
    const renewed = await obligations.changeObligation(ownerId, obligation.value.id, renewal);
    expect((await obligations.changeObligation(ownerId, obligation.value.id, renewal)).replayed).toBe(true);
    expect(renewed.value.untilDate).toBe("2026-04-30");
    rows = (await obligations.obligationsOverview(ownerId)).occurrences
      .filter((item) => item.obligationId === obligation.value.id);
    expect(rows.map((item) => item.dueDate)).toEqual([
      "2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30",
    ]);
    expect(rows.find((item) => item.id === february.id)).toMatchObject({ paidAmount: "4", remaining: "6" });
    expect(await getDb().collection("reminders").countDocuments({ ownerId,
      sourceType: "paymentOccurrence" })).toBe(4);
    await expect(obligations.changeObligation(ownerId, obligation.value.id, { action: "renew",
      untilDate: "2026-04-30", expectedVersion: renewed.value.version,
      operationId: crypto.randomUUID() })).rejects.toThrow("INVALID_RENEWAL_DATE");
  }, 120000);

  it("adjusts and voids a payment without losing the remaining amount or duplicating cash", async () => {
    const [obligations, finance, { getDb }] = await Promise.all([
      import("../../src/modules/obligations/service"), import("../../src/modules/finance/service"),
      import("../../src/core/db/client"),
    ]);
    const ownerId = `payment-correction-${crypto.randomUUID()}`;
    const [first, second] = await Promise.all([
      finance.createAccount(ownerId, { name: "First wallet", currency: "IRT", openingBalance: "1000",
        operationId: crypto.randomUUID() }),
      finance.createAccount(ownerId, { name: "Second wallet", currency: "IRT", openingBalance: "500",
        operationId: crypto.randomUUID() }),
    ]);
    const obligation = await obligations.createObligation(ownerId, { kind: "bill", title: "Water bill",
      currency: "IRT", amount: "100", counterparty: "Utility", firstDueDate: "2026-12-15",
      frequency: "once", calendar: "gregorian", monthEndPolicy: "last-day", untilDate: null,
      operationId: crypto.randomUUID() });
    const occurrence = (await obligations.obligationsOverview(ownerId)).occurrences
      .find((item) => item.obligationId === obligation.value.id)!;
    const full = await obligations.payOccurrence(ownerId, occurrence.id, { amount: "100", accountId: first.value.id,
      expectedVersion: occurrence.version, operationId: crypto.randomUUID() });
    expect(full.value.occurrence.status).toBe("paid");
    expect(await finance.accountBalance(ownerId, (await finance.accountOwned(ownerId, first.value.id))!)).toBe("900");
    const payment = (await obligations.obligationsOverview(ownerId)).payments[0];
    await expect(obligations.correctPayment("owner-b", payment.id, { action: "adjust", amount: "40",
      accountId: second.value.id, reason: "Wrong account", expectedVersion: payment.version,
      operationId: crypto.randomUUID() })).rejects.toThrow("PAYMENT_NOT_FOUND_OR_CONFLICT");
    await expect(obligations.correctPayment(ownerId, payment.id, { action: "adjust", amount: "120",
      accountId: second.value.id, reason: "Wrong amount", expectedVersion: payment.version,
      operationId: crypto.randomUUID() })).rejects.toThrow("PAYMENT_EXCEEDS_REMAINING");
    const correction = { action: "adjust", amount: "40", accountId: second.value.id,
      reason: "Wrong amount and account", expectedVersion: payment.version, operationId: crypto.randomUUID() };
    const adjusted = await obligations.correctPayment(ownerId, payment.id, correction);
    expect((await obligations.correctPayment(ownerId, payment.id, correction)).replayed).toBe(true);
    expect(adjusted.value.occurrence.status).toBe("due");
    expect(adjusted.value.occurrence.remaining).toBe("60");
    expect(await finance.accountBalance(ownerId, (await finance.accountOwned(ownerId, first.value.id))!)).toBe("1000");
    expect(await finance.accountBalance(ownerId, (await finance.accountOwned(ownerId, second.value.id))!)).toBe("460");
    expect((await getDb().collection("reminders").findOne({ ownerId,
      sourceRef: `obligation:${occurrence.id}` }))?.status).toBe("queued");
    expect((await getDb().collection("reminders").findOne({ ownerId,
      sourceRef: `obligation:${occurrence.id}` }))?.message).toBe("60 IRT");
    const remainder = await obligations.payOccurrence(ownerId, occurrence.id, { amount: "60",
      accountId: second.value.id, expectedVersion: adjusted.value.occurrence.version,
      operationId: crypto.randomUUID() });
    expect(remainder.value.occurrence.status).toBe("paid");
    const voided = await obligations.correctPayment(ownerId, payment.id, { action: "void",
      reason: "Payment never occurred", expectedVersion: adjusted.value.payment.version,
      operationId: crypto.randomUUID() });
    expect(voided.value.occurrence.remaining).toBe("40");
    expect(voided.value.payment.voidedAt).toBeTruthy();
    expect(await finance.accountBalance(ownerId, (await finance.accountOwned(ownerId, second.value.id))!)).toBe("440");
    expect((await getDb().collection("reminders").findOne({ ownerId,
      sourceRef: `obligation:${occurrence.id}` }))?.status).toBe("queued");
    expect(await getDb().collection("financialTransactions").countDocuments({ ownerId,
      kind: "expense", reversedAt: { $exists: false } })).toBe(1);
    expect(await getDb().collection("paymentCorrections").countDocuments({ ownerId,
      paymentId: new ObjectId(payment.id) })).toBe(2);
  }, 120000);

  it("keeps an owned payment receipt linked after a cash correction", async () => {
    const [obligations, finance, files, links, { getDb }, { default: sharp }] = await Promise.all([
      import("../../src/modules/obligations/service"), import("../../src/modules/finance/service"),
      import("../../src/modules/files/service"), import("../../src/core/relations/service"),
      import("../../src/core/db/client"), import("sharp"),
    ]);
    const root = await mkdtemp(join(tmpdir(), "lifeos-payment-receipt-"));
    process.env.PRIVATE_STORAGE_DIR = root;
    const ownerId = `payment-receipt-${crypto.randomUUID()}`;
    try {
      const account = await finance.createAccount(ownerId, { name: "Receipt wallet", currency: "IRT",
        openingBalance: "1000", operationId: crypto.randomUUID() });
      const obligation = await obligations.createObligation(ownerId, { kind: "bill", title: "Water bill",
        currency: "IRT", amount: "100", counterparty: null, firstDueDate: "2026-12-15",
        frequency: "once", calendar: "gregorian", monthEndPolicy: "last-day", untilDate: null,
        operationId: crypto.randomUUID() });
      const occurrence = (await obligations.obligationsOverview(ownerId)).occurrences
        .find((item) => item.obligationId === obligation.value.id)!;
      await obligations.payOccurrence(ownerId, occurrence.id, { amount: "100", accountId: account.value.id,
        expectedVersion: occurrence.version, operationId: crypto.randomUUID() });
      const payment = (await obligations.obligationsOverview(ownerId)).payments[0];
      const png = await sharp({ create: { width: 8, height: 8, channels: 3,
        background: "#203050" } }).png().toBuffer();
      const file = await files.uploadFile(ownerId, { filename: "payment-receipt.png", tags: [],
        operationId: crypto.randomUUID() }, png);
      await expect(obligations.attachPaymentReceipt("owner-b", payment.id, { fileId: file.value.id,
        expectedVersion: payment.version, operationId: crypto.randomUUID() }))
        .rejects.toThrow("PAYMENT_NOT_FOUND_OR_CONFLICT");
      const attached = await obligations.attachPaymentReceipt(ownerId, payment.id, { fileId: file.value.id,
        expectedVersion: payment.version, operationId: crypto.randomUUID() });
      expect(attached.value.receiptFileId).toBe(file.value.id);
      const related = await links.listLinks(ownerId, { type: "file", id: file.value.id }, "en");
      expect(related?.some((item) => item.other.type === "payment" && item.other.id === payment.id)).toBe(true);
      expect(related?.some((item) => item.other.type === "transaction" &&
        item.other.id === payment.transactionId)).toBe(true);
      const corrected = await obligations.correctPayment(ownerId, payment.id, { action: "adjust",
        amount: "80", accountId: account.value.id, reason: "Wrong payment amount",
        expectedVersion: attached.value.version, operationId: crypto.randomUUID() });
      expect(corrected.value.payment.receiptFileId).toBe(file.value.id);
      const financeView = await finance.financeOverview(ownerId);
      expect(financeView.transactions.find((item) => item.id === corrected.value.payment.transactionId)
        ?.receiptFileId).toBe(file.value.id);
      const relatedAfter = await links.listLinks(ownerId, { type: "file", id: file.value.id }, "en");
      expect(relatedAfter?.some((item) => item.other.type === "transaction" &&
        item.other.id === corrected.value.payment.transactionId)).toBe(true);
      await expect(files.deleteFile(ownerId, file.value.id, file.value.version,
        crypto.randomUUID())).rejects.toThrow("FILE_IN_USE");
      expect(await getDb().collection("paymentCorrections").countDocuments({ ownerId,
        paymentId: new ObjectId(payment.id) })).toBe(1);
    } finally {
      delete process.env.PRIVATE_STORAGE_DIR;
      await rm(root, { recursive: true, force: true });
    }
  }, 120000);

  it("splits principal, interest and fees in one payment cash entry", async () => {
    const [obligations, finance, { localDate }] = await Promise.all([
      import("../../src/modules/obligations/service"), import("../../src/modules/finance/service"),
      import("../../src/core/time/local-date"),
    ]);
    const ownerId = `payment-components-${crypto.randomUUID()}`;
    const today = localDate(new Date(), "Asia/Tehran");
    const account = await finance.createAccount(ownerId, { name: "Components wallet", currency: "IRT",
      openingBalance: "1000", operationId: crypto.randomUUID() });
    const make = async (kind: "loan-borrowed" | "loan-lent" | "bill", title: string) => {
      const obligation = await obligations.createObligation(ownerId, { kind, title, currency: "IRT",
        amount: "100", counterparty: null, firstDueDate: "2027-01-15", frequency: "once",
        calendar: "gregorian", monthEndPolicy: "last-day", untilDate: null,
        operationId: crypto.randomUUID() });
      return (await obligations.obligationsOverview(ownerId)).occurrences
        .find((item) => item.obligationId === obligation.value.id)!;
    };
    const debt = await make("loan-borrowed", "Debt components");
    await finance.saveBudget(ownerId, { category: "Debt components", currency: "IRT",
      periodStart: today, periodEnd: today, limit: "10", operationId: crypto.randomUUID() });
    await obligations.payOccurrence(ownerId, debt.id, { amount: "40", interest: "5", fee: "2",
      accountId: account.value.id, expectedVersion: debt.version, operationId: crypto.randomUUID() });
    let payment = (await obligations.obligationsOverview(ownerId)).payments
      .find((item) => item.occurrenceId === debt.id)!;
    expect(payment).toMatchObject({ amount: "40", interest: "5", fee: "2" });
    let transaction = (await finance.financeOverview(ownerId)).transactions
      .find((item) => item.id === payment.transactionId)!;
    expect(transaction).toMatchObject({ kind: "loan-principal", amount: "47",
      principalAmount: "40", consumerExpenseAmount: "7", consumerIncomeAmount: "0" });
    expect(await finance.accountBalance(ownerId, (await finance.accountOwned(ownerId,
      account.value.id))!)).toBe("953");
    expect((await finance.budgetReport(ownerId, today, today))[0].spent).toBe("7");
    await obligations.correctPayment(ownerId, payment.id, { action: "adjust", amount: "40",
      interest: "3", fee: "2", accountId: account.value.id, reason: "Interest was lower",
      expectedVersion: payment.version, operationId: crypto.randomUUID() });
    payment = (await obligations.obligationsOverview(ownerId)).payments
      .find((item) => item.occurrenceId === debt.id)!;
    transaction = (await finance.financeOverview(ownerId)).transactions
      .find((item) => item.id === payment.transactionId)!;
    expect(transaction.amount).toBe("45");
    expect((await finance.budgetReport(ownerId, today, today))[0].spent).toBe("5");
    const receivable = await make("loan-lent", "Receivable components");
    await obligations.payOccurrence(ownerId, receivable.id, { amount: "30", interest: "4", fee: "1",
      accountId: account.value.id, expectedVersion: receivable.version, operationId: crypto.randomUUID() });
    const received = (await obligations.obligationsOverview(ownerId)).payments
      .find((item) => item.occurrenceId === receivable.id)!;
    expect((await finance.financeOverview(ownerId)).transactions
      .find((item) => item.id === received.transactionId)).toMatchObject({
        kind: "loan-receipt", amount: "33", principalAmount: "30",
        consumerIncomeAmount: "4", consumerExpenseAmount: "1",
      });
    const bill = await make("bill", "Bill components");
    await obligations.payOccurrence(ownerId, bill.id, { amount: "20", interest: "2", fee: "1",
      accountId: account.value.id, expectedVersion: bill.version, operationId: crypto.randomUUID() });
    const report = await finance.periodReport(ownerId, { accountId: account.value.id,
      start: today, end: today });
    expect(report).toMatchObject({ openingBalance: "1000", closingBalance: "965",
      totals: { expense: "29", income: "4", loanPrincipal: "40", loanReceipts: "30" } });
    expect(report.categories).toEqual(expect.arrayContaining([
      { name: "Debt components", amount: "5" }, { name: "Receivable components", amount: "1" },
      { name: "Bill components", amount: "23" },
    ]));
  }, 120000);

  it("reports one account in its native currency across a DST boundary and reversals", async () => {
    const [finance, preferences, { getDb }] = await Promise.all([
      import("../../src/modules/finance/service"), import("../../src/design/preferences"),
      import("../../src/core/db/client"),
    ]);
    const ownerId = `period-report-${crypto.randomUUID()}`;
    await getDb().collection("userPreferences").insertOne({
      ...preferences.defaultPreferences(ownerId), timezone: "Europe/Berlin",
    });
    const first = await finance.createAccount(ownerId, { name: "Reporting wallet", currency: "EUR",
      openingBalance: "100", operationId: crypto.randomUUID() });
    const second = await finance.createAccount(ownerId, { name: "Transit wallet", currency: "EUR",
      openingBalance: "50", operationId: crypto.randomUUID() });
    await finance.saveBudget(ownerId, { category: "Food", currency: "EUR", periodStart: "2026-03-29",
      periodEnd: "2026-03-29", limit: "4", operationId: crypto.randomUUID() });
    const add = (kind: "income" | "expense" | "transfer", amount: string, occurredAt: string,
      category: string, destinationAccountId: string | null = null) => finance.createTransaction(ownerId, {
      kind, amount, accountId: first.value.id, destinationAccountId, category, occurredAt,
      sourceRef: null, operationId: crypto.randomUUID(),
    });
    await add("income", "20", "2026-03-28T22:30:00.000Z", "Salary");
    const expense = await add("expense", "5", "2026-03-28T23:30:00.000Z", "Food");
    await add("income", "10", "2026-03-29T21:30:00.000Z", "Gift");
    await add("transfer", "7", "2026-03-29T10:00:00.000Z", "transfer", second.value.id);
    await add("expense", "3", "2026-03-29T22:30:00.000Z", "Food");
    const query = { accountId: first.value.id, start: "2026-03-29", end: "2026-03-29" };
    await expect(finance.periodReport("owner-b", query)).rejects.toThrow("ACCOUNT_NOT_FOUND");
    const report = await finance.periodReport(ownerId, query);
    expect(report).toMatchObject({ currency: "EUR", timezone: "Europe/Berlin",
      fromInclusive: "2026-03-28T23:00:00.000Z", untilExclusive: "2026-03-29T22:00:00.000Z",
      openingBalance: "120.00", closingBalance: "118.00", netChange: "-2.00",
      totals: { income: "10.00", expense: "5.00", transferOut: "7.00", transferIn: "0.00" },
      categories: [{ name: "Food", amount: "5.00" }],
      days: [{ date: "2026-03-29", income: "10.00", expense: "5.00", net: "-2.00" }],
    });
    expect((await finance.budgetReport(ownerId, "2026-03-29", "2026-03-29"))[0].spent).toBe("5");
    expect(await getDb().collection("automationEvents").countDocuments({ ownerId,
      trigger: "finance.budget.exceeded" })).toBe(1);
    const destination = await finance.periodReport(ownerId, { ...query, accountId: second.value.id });
    expect(destination).toMatchObject({ openingBalance: "50.00", closingBalance: "57.00",
      totals: { income: "0.00", expense: "0.00", transferIn: "7.00" } });
    await finance.reverseTransaction(ownerId, expense.value.id, { reason: "Duplicate charge",
      expectedVersion: expense.value.version, operationId: crypto.randomUUID() });
    const restated = await finance.periodReport(ownerId, query);
    expect(restated).toMatchObject({ openingBalance: "120.00", closingBalance: "123.00",
      totals: { expense: "0.00" }, categories: [] });
    expect((await finance.budgetReport(ownerId, "2026-03-29", "2026-03-29"))[0].spent).toBe("0");
    await expect(finance.periodReport(ownerId, { ...query, end: "2027-04-01" }))
      .rejects.toThrow();
  }, 120000);

  it("keeps dashboard layout private, ordered and versioned", async () => {
    const dashboard = await import("../../src/modules/dashboard/service");
    const current = await dashboard.dashboardConfig("owner-a");
    const input = { widgets: [{ id: "today" as const, size: "small" as const },
      { id: "habits" as const, size: "wide" as const }],
      enabledModules: ["F02", "F06", "F10"], expectedVersion: current.version,
      operationId: crypto.randomUUID() };
    const saved = await dashboard.saveDashboard("owner-a", input);
    expect((await dashboard.saveDashboard("owner-a", input)).replayed).toBe(true);
    expect((await dashboard.dashboardConfig("owner-a")).widgets).toEqual(input.widgets);
    expect((await dashboard.dashboardConfig("owner-b")).widgets).not.toEqual(input.widgets);
    expect(saved.value.version).toBe(current.version + 1);
    await expect(dashboard.saveDashboard("owner-a", { ...input, operationId: crypto.randomUUID() }))
      .rejects.toThrow("VERSION_CONFLICT");
    await expect(dashboard.saveDashboard("owner-a", { ...input, widgets: [input.widgets[0], input.widgets[0]],
      operationId: crypto.randomUUID(), expectedVersion: saved.value.version }))
      .rejects.toThrow();
  }, 120000);

  it("fires a licensed market alert only on a fresh threshold crossing", async () => {
    const [{ getDb }, market] = await Promise.all([
      import("../../src/core/db/client"), import("../../src/modules/market/service"),
    ]);
    const previousKey = process.env.ARZHAAM_APP_KEY;
    delete process.env.ARZHAAM_APP_KEY;
    expect(market.marketProvider().id).toBe("nerkhara");
    const saved = await market.setWatchlist("owner-a", { symbols: ["usd"], operationId: crypto.randomUUID() });
    expect(saved.value.symbols).toEqual(["usd"]);
    const alert = await market.createAlert("owner-a", { symbol: "usd", direction: "above",
      threshold: "110", operationId: crypto.randomUUID() });
    const values = [100, 120];
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ rates: [{ assetId: "usd",
      price: values.shift(), updatedAt: new Date().toISOString() }],
      meta: { currency: "toman", source: "live" } }), { status: 200 })));
    process.env.ARZHAAM_APP_KEY = "test-key";
    try {
      expect((await market.marketOverview("owner-a")).state).toBe("live");
      expect(await getDb().collection("notifications").countDocuments({ ownerId: "owner-a", kind: "market.alert" })).toBe(0);
      await getDb().collection("quoteCache").updateOne({ provider: "arzhaam", symbol: "usd" },
        { $set: { fetchedAt: new Date(0) } });
      expect((await market.marketOverview("owner-a")).quotes[0].value).toBe("120");
      expect(await getDb().collection("notifications").countDocuments({ ownerId: "owner-a", kind: "market.alert" })).toBe(1);
      expect((await market.marketOverview("owner-a")).alerts[0].id).toBe(alert.value.id);
      expect(await getDb().collection("notifications").countDocuments({ ownerId: "owner-a", kind: "market.alert" })).toBe(1);
      expect((await market.marketOverview("owner-b")).alerts).toHaveLength(0);
    } finally { vi.unstubAllGlobals();
      if (previousKey === undefined) delete process.env.ARZHAAM_APP_KEY;
      else process.env.ARZHAAM_APP_KEY = previousKey; }
  }, 120000);

  it("maps the public market feed to distinct assets and rejects stale source data", async () => {
    const [{ getDb }, market] = await Promise.all([
      import("../../src/core/db/client"), import("../../src/modules/market/service"),
    ]);
    const previousKey = process.env.ARZHAAM_APP_KEY;
    delete process.env.ARZHAAM_APP_KEY;
    let stale = false;
    const timestamp = new Date(Date.now() - 60000).toISOString().replace(/Z$/, "");
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ api: "nerkhara/v1", items: [
      { id: "usd", unit: "IRT", price: 100, updated_utc: timestamp, stale },
      { id: "gold-18k", unit: "IRT", price: 200, updated_utc: timestamp, stale: false },
      { id: "usdt", unit: "IRT", price: 101, updated_utc: timestamp, stale: false },
    ] }), { status: 200 }));
    vi.stubGlobal("fetch", fetcher);
    try {
      const ownerId = `market-feed-${crypto.randomUUID()}`;
      const first = await market.marketOverview(ownerId);
      expect(first.provider).toBe("nerkhara");
      expect(first.state).toBe("live");
      expect(first.quotes.map((quote) => quote.symbol)).toEqual(expect.arrayContaining(["usd", "gold_18", "usdt"]));
      expect(first.quotes.find((quote) => quote.symbol === "gold_18")?.value).toBe("200");
      expect(first.quotes.find((quote) => quote.symbol === "usd")?.unit).toBe("IRT / USD");
      expect((await market.marketOverview(ownerId)).state).toBe("cached");
      expect(fetcher).toHaveBeenCalledTimes(1);
      stale = true;
      await getDb().collection("quoteCache").updateMany({ provider: "nerkhara" },
        { $set: { fetchedAt: new Date(0) } });
      expect((await market.marketOverview(ownerId)).state).toBe("stale");
    } finally { vi.unstubAllGlobals();
      if (previousKey === undefined) delete process.env.ARZHAAM_APP_KEY;
      else process.env.ARZHAAM_APP_KEY = previousKey; }
  }, 120000);

  it("applies an owned mode to dashboard and theme without copying data", async () => {
    const [modes, dashboard, preferences, { themes }] = await Promise.all([
      import("../../src/modules/modes/service"), import("../../src/modules/dashboard/service"),
      import("../../src/design/preferences"), import("../../src/design/themes"),
    ]);
    const created = await modes.createMode("owner-a", { name: "My study", themeId: "indigo",
      widgets: [{ id: "reading", size: "wide" }], shortcuts: ["F11", "F12"],
      notificationPolicy: "quiet", operationId: crypto.randomUUID() });
    expect((await modes.modesOverview("owner-b")).modes.some((item) => item.id === created.value.id)).toBe(false);
    await expect(modes.modeAction("owner-b", created.value.id, { action: "activate",
      operationId: crypto.randomUUID() })).rejects.toThrow("MODE_NOT_FOUND");
    await modes.modeAction("owner-a", created.value.id, { action: "activate", operationId: crypto.randomUUID() });
    expect((await dashboard.dashboardConfig("owner-a")).widgets).toEqual(created.value.widgets);
    expect(await preferences.getActiveTheme("owner-a")).toEqual(themes.indigo.tokens);
    const owned = (await modes.modesOverview("owner-a")).modes.find((item) => item.id === created.value.id)!;
    await modes.modeAction("owner-a", created.value.id, { action: "delete",
      expectedVersion: owned.version, operationId: crypto.randomUUID() });
    expect((await preferences.getPreferences("owner-a")).activeModeId).toBe("default");
  }, 120000);

  it("activates a scheduled mode once across lease recovery and disables it with its mode", async () => {
    const [modes, preferences, { getDb }] = await Promise.all([
      import("../../src/modules/modes/service"), import("../../src/design/preferences"),
      import("../../src/core/db/client"),
    ]);
    const ownerId = `scheduled-mode-${crypto.randomUUID()}`;
    await getDb().collection<{ _id: string; email: string }>("user").insertOne({ _id: ownerId,
      email: `${ownerId}@example.test` });
    const mode = await modes.createMode(ownerId, { name: "Quiet study", themeId: "indigo",
      widgets: [{ id: "reading", size: "wide" }], shortcuts: ["F18"],
      notificationPolicy: "quiet", operationId: crypto.randomUUID() });
    const input = { modeId: mode.value.id, localTime: "09:00", weekdays: [1, 3, 5],
      operationId: crypto.randomUUID() };
    const schedule = await modes.createModeSchedule(ownerId, input);
    expect((await modes.createModeSchedule(ownerId, input)).replayed).toBe(true);
    expect(schedule.value.weekdays).toEqual([1, 3, 5]);
    expect((await modes.modesOverview("owner-b")).schedules.some((item) => item.id === schedule.value.id))
      .toBe(false);
    await expect(modes.changeModeSchedule("owner-b", schedule.value.id, { action: "disable",
      expectedVersion: schedule.value.version, operationId: crypto.randomUUID() }))
      .rejects.toThrow("MODE_SCHEDULE_NOT_FOUND_OR_CONFLICT");
    const scheduleId = new ObjectId(schedule.value.id);
    const oldOperation = (await modes.modeScheduleCollection().findOne({ _id: scheduleId, ownerId }))!
      .nextOperationId;
    const now = new Date();
    await modes.modeScheduleCollection().updateOne({ _id: scheduleId, ownerId }, { $set: {
      nextRunAt: new Date(now.getTime() - 60000), leaseUntil: new Date(now.getTime() + 60000) } });
    expect(await modes.processOneModeSchedule(now)).toBe(false);
    await modes.modeScheduleCollection().updateOne({ _id: scheduleId, ownerId }, { $set: {
      leaseUntil: new Date(now.getTime() - 1000) } });
    expect((await Promise.all([modes.processOneModeSchedule(now), modes.processOneModeSchedule(now)]))
      .sort()).toEqual([false, true]);
    expect((await preferences.getPreferences(ownerId)).activeModeId).toBe(mode.value.id);
    expect((await modes.modeScheduleCollection().findOne({ _id: scheduleId, ownerId }))?.nextRunAt.getTime())
      .toBeGreaterThan(now.getTime());
    expect(await getDb().collection("operationReceipts").countDocuments({ ownerId,
      operationId: oldOperation })).toBe(1);
    const versionAfterFirst = (await preferences.getPreferences(ownerId)).version;
    await modes.modeScheduleCollection().updateOne({ _id: scheduleId, ownerId }, { $set: {
      nextRunAt: new Date(now.getTime() - 60000), nextOperationId: oldOperation, leaseUntil: null } });
    expect(await modes.processOneModeSchedule(now)).toBe(true);
    expect((await preferences.getPreferences(ownerId)).version).toBe(versionAfterFirst);
    const current = (await modes.modesOverview(ownerId)).schedules.find((item) => item.id === schedule.value.id)!;
    await modes.changeModeSchedule(ownerId, schedule.value.id, { action: "disable",
      expectedVersion: current.version, operationId: crypto.randomUUID() });
    expect(await modes.processOneModeSchedule(now)).toBe(false);
    const disabled = (await modes.modesOverview(ownerId)).schedules.find((item) => item.id === schedule.value.id)!;
    await modes.changeModeSchedule(ownerId, schedule.value.id, { action: "enable",
      expectedVersion: disabled.version, operationId: crypto.randomUUID() });
    const custom = (await modes.modesOverview(ownerId)).modes.find((item) => item.id === mode.value.id)!;
    await modes.modeAction(ownerId, mode.value.id, { action: "delete",
      expectedVersion: custom.version, operationId: crypto.randomUUID() });
    expect((await modes.modesOverview(ownerId)).schedules.find((item) => item.id === schedule.value.id)
      ?.enabled).toBe(false);
  }, 120000);

  it("keeps private PDF progress tied to an explicit reading session", async () => {
    const root = await mkdtemp(join(tmpdir(), "lifeos-books-"));
    process.env.PRIVATE_STORAGE_DIR = root;
    try {
      const [files, library, goals, { getDb }] = await Promise.all([
        import("../../src/modules/files/service"), import("../../src/modules/library/service"),
        import("../../src/modules/goals/service"), import("../../src/core/db/client"),
      ]);
      const file = await files.uploadFile("owner-a", { filename: "private.pdf", operationId: crypto.randomUUID() },
        Buffer.from("%PDF-1.7\nprivate book\n"));
      const goal = await goals.createGoalWithTask("owner-a", { title: "Read", description: "",
        taskTitle: "Read first chapter", operationId: crypto.randomUUID() });
      const input = { fileId: file.value.id, title: "Private book", category: "Study", goalId: goal.goalId,
        operationId: crypto.randomUUID() };
      const book = await library.createBook("owner-a", input);
      expect((await library.createBook("owner-a", input)).replayed).toBe(true);
      expect(await library.getBook("owner-b", book.value.id)).toBeNull();
      expect((await library.getBook("owner-a", book.value.id))?.readPage).toBe(0);
      const display = await library.updateDisplay("owner-a", book.value.id, { currentPage: 3, pageCount: 10,
        layout: "paged", zoom: 1.25, expectedVersion: book.value.version, operationId: crypto.randomUUID() });
      expect(display.value.readPage).toBe(0);
      const started = await library.readingSession("owner-a", book.value.id, { action: "start",
        operationId: crypto.randomUUID() });
      expect((await library.getBook("owner-a", book.value.id))?.activeSession?.id).toBe(started.value.id);
      await library.pageAction("owner-a", book.value.id, { page: 3, action: "note", text: "Important",
        operationId: crypto.randomUUID() });
      const ended = await library.readingSession("owner-a", book.value.id, { action: "finish", endPage: 3,
        operationId: crypto.randomUUID() });
      expect(ended.value.readPage).toBe(3);
      expect((await library.getBook("owner-a", book.value.id))?.notes).toEqual([{ page: 3, text: "Important" }]);
      expect((await getDb().collection("goalProgress").findOne({ ownerId: "owner-a",
        sourceRef: `book:${book.value.id}` }))?.delta.toString()).toBe("3");
      await library.readingSession("owner-a", book.value.id, { action: "start",
        operationId: crypto.randomUUID() });
      await library.readingSession("owner-a", book.value.id, { action: "finish", endPage: 8,
        operationId: crypto.randomUUID() });
      expect((await library.getBook("owner-a", book.value.id))?.readPage).toBe(8);
      const recent = await library.listReadingSessions("owner-a", book.value.id);
      expect(recent.items).toHaveLength(2);
      const latest = recent.items[0];
      await expect(library.correctReadingSession("owner-b", book.value.id, latest.id, { endPage: 1,
        reason: "Wrong page", expectedVersion: latest.version, operationId: crypto.randomUUID() }))
        .rejects.toThrow("BOOK_NOT_FOUND");
      const correctionId = crypto.randomUUID();
      const corrected = await library.correctReadingSession("owner-a", book.value.id, latest.id, {
        endPage: 1, reason: "Wrong page", expectedVersion: latest.version, operationId: correctionId });
      expect(corrected.value).toMatchObject({ readPage: 3, session: { id: latest.id, endPage: 1 } });
      expect((await library.correctReadingSession("owner-a", book.value.id, latest.id, {
        endPage: 1, reason: "Wrong page", expectedVersion: latest.version, operationId: correctionId })).replayed)
        .toBe(true);
      expect((await getDb().collection("goalProgress").findOne({ ownerId: "owner-a",
        sourceRef: `book:${book.value.id}` }))?.delta.toString()).toBe("3");
      await expect(library.correctReadingSession("owner-a", book.value.id, latest.id, { endPage: 2,
        reason: "Stale edit", expectedVersion: latest.version, operationId: crypto.randomUUID() }))
        .rejects.toThrow("VERSION_CONFLICT");
      const older = recent.items[1];
      await library.correctReadingSession("owner-a", book.value.id, older.id, { endPage: 2,
        reason: "Wrong earlier page", expectedVersion: older.version, operationId: crypto.randomUUID() });
      expect((await library.getBook("owner-a", book.value.id))?.readPage).toBe(2);
      expect((await getDb().collection("goalProgress").findOne({ ownerId: "owner-a",
        sourceRef: `book:${book.value.id}` }))?.delta.toString()).toBe("2");
      expect(await getDb().collection("readingSessionCorrections").countDocuments({ ownerId: "owner-a",
        bookId: new ObjectId(book.value.id) })).toBe(2);
    } finally { delete process.env.PRIVATE_STORAGE_DIR; await rm(root, { recursive: true, force: true }); }
  }, 120000);

  it("keeps audio tracks, playlists and playback position private", async () => {
    const root = await mkdtemp(join(tmpdir(), "lifeos-audio-"));
    process.env.PRIVATE_STORAGE_DIR = root;
    try {
      const [files, audio] = await Promise.all([
        import("../../src/modules/files/service"), import("../../src/modules/audio/service"),
      ]);
      const file = await files.uploadFile("owner-a", { filename: "private.mp3",
        operationId: crypto.randomUUID() }, Buffer.from("ID3private sound"));
      await expect(audio.createTrack("owner-b", { fileId: file.value.id, title: "Mine", artist: "",
        operationId: crypto.randomUUID() })).rejects.toThrow("AUDIO_FILE_NOT_FOUND");
      const track = await audio.createTrack("owner-a", { fileId: file.value.id, title: "Mine", artist: "Local",
        operationId: crypto.randomUUID() });
      const playlist = await audio.createPlaylist("owner-a", { name: "Quiet", trackIds: [track.value.id],
        operationId: crypto.randomUUID() });
      expect(playlist.value.trackIds).toEqual([track.value.id]);
      await expect(audio.createPlaylist("owner-b", { name: "Stolen", trackIds: [track.value.id],
        operationId: crypto.randomUUID() })).rejects.toThrow("TRACK_NOT_FOUND");
      const progress = await audio.saveProgress("owner-a", { trackId: track.value.id,
        positionSeconds: 30, durationSeconds: 60, operationId: crypto.randomUUID() });
      expect(progress.value.positionSeconds).toBe(30);
      expect((await audio.audioOverview("owner-a")).tracks[0].positionSeconds).toBe(30);
      expect((await audio.audioOverview("owner-b")).tracks).toHaveLength(0);
      await expect(files.deleteFile("owner-a", file.value.id, file.value.version,
        crypto.randomUUID())).rejects.toThrow("FILE_IN_USE");
    } finally { delete process.env.PRIVATE_STORAGE_DIR; await rm(root, { recursive: true, force: true }); }
  }, 120000);

  it("validates owned custom records and preserves values after schema retirement", async () => {
    const collections = await import("../../src/modules/collections/service");
    const input = { name: "Reading log", fields: [{ key: "status", label: "Status", type: "select" as const,
      required: true, options: ["open", "done"], retired: false }], operationId: crypto.randomUUID() };
    const created = await collections.createCollection("owner-a", input);
    expect((await collections.createCollection("owner-a", input)).replayed).toBe(true);
    await expect(collections.createRecord("owner-b", created.value.id, { title: "Borrowed",
      values: { status: "open" }, operationId: crypto.randomUUID() })).rejects.toThrow("COLLECTION_NOT_FOUND");
    await expect(collections.createRecord("owner-a", created.value.id, { title: "Invalid",
      values: { status: "other" }, operationId: crypto.randomUUID() })).rejects.toThrow("INVALID_FIELD");
    const record = await collections.createRecord("owner-a", created.value.id, { title: "Read today",
      values: { status: "open" }, operationId: crypto.randomUUID() });
    expect((await collections.listRecords("owner-a", created.value.id, "read"))?.items[0].id).toBe(record.value.id);
    expect(await collections.getRecord("owner-b", record.value.id)).toBeNull();
    const draft = { fields: [], expectedVersion: created.value.version, operationId: crypto.randomUUID() };
    const preview = await collections.previewSchemaChange("owner-a", created.value.id, draft);
    expect(preview.affectedRecords).toBe(1);
    expect(preview.retired).toEqual(["status"]);
    const changed = await collections.changeSchema("owner-a", created.value.id, draft);
    expect(changed.value.schemaVersion).toBe(2);
    expect((await collections.getRecord("owner-a", record.value.id))?.values.status).toBe("open");
    await expect(collections.updateRecord("owner-a", record.value.id, { title: "Read today",
      values: { status: "done" }, expectedVersion: record.value.version,
      operationId: crypto.randomUUID() })).rejects.toThrow("UNKNOWN_FIELD");
  }, 120000);

  it("filters personal records by active typed schema fields without exposing retired values", async () => {
    const collections = await import("../../src/modules/collections/service");
    const created = await collections.createCollection("owner-a", { name: "Typed filter QA",
      fields: [
        { key: "status", label: "Status", type: "select", required: true,
          options: ["open", "done"], retired: false },
        { key: "topic", label: "Topic", type: "text", required: false, options: [], retired: false },
        { key: "amount", label: "Amount", type: "number", required: false, options: [], retired: false },
        { key: "day", label: "Day", type: "date", required: false, options: [], retired: false },
      ], operationId: crypto.randomUUID() });
    const first = await collections.createRecord("owner-a", created.value.id, { title: "Morning reading",
      values: { status: "open", topic: "Sky book", amount: "۱۲٫۵", day: "2026-12-10" },
      operationId: crypto.randomUUID() });
    await collections.createRecord("owner-a", created.value.id, { title: "Evening reading",
      values: { status: "done", topic: "Moon book", amount: "7", day: "2026-12-11" },
      operationId: crypto.randomUUID() });
    for (const fieldFilter of [{ field: "status", value: "open" }, { field: "topic", value: "SKY" },
      { field: "amount", value: "12.5" }, { field: "day", value: "2026-12-10" }]) {
      const result = await collections.listRecords("owner-a", created.value.id, "", undefined, fieldFilter);
      expect(result?.items.map((item) => item.id)).toEqual([first.value.id]);
    }
    await expect(collections.listRecords("owner-a", created.value.id, "", undefined,
      { field: "unknown", value: "open" })).rejects.toThrow("INVALID_FILTER");
    await expect(collections.listRecords("owner-a", created.value.id, "", undefined,
      { field: "status", value: "other" })).rejects.toThrow("INVALID_FILTER");
    expect(await collections.listRecords("owner-b", created.value.id, "", undefined,
      { field: "status", value: "open" })).toBeNull();
    const changed = await collections.changeSchema("owner-a", created.value.id, {
      fields: created.value.fields.filter((field) => field.key !== "status"),
      expectedVersion: created.value.version, operationId: crypto.randomUUID(),
    });
    expect(changed.value.fields.find((field) => field.key === "status")?.retired).toBe(true);
    await expect(collections.listRecords("owner-a", created.value.id, "", undefined,
      { field: "status", value: "open" })).rejects.toThrow("INVALID_FILTER");
    expect((await collections.getRecord("owner-a", first.value.id))?.values.status).toBe("open");
  }, 120000);

  it("keeps API widgets on approved adapters and private to their owner", async () => {
    const widgets = await import("../../src/modules/collections/api-widgets");
    await expect(widgets.createApiWidget("owner-a", { name: "Unsafe", adapter: "weather",
      path: "http://127.0.0.1/admin", display: "number", refreshMinutes: 15,
      operationId: crypto.randomUUID() })).rejects.toThrow();
    const created = await widgets.createApiWidget("owner-a", { name: "Temperature", adapter: "weather",
      path: "current.temperature_2m", display: "number", refreshMinutes: 15,
      operationId: crypto.randomUUID() });
    await expect(widgets.createApiWidget("owner-a", { name: "Invalid chart", adapter: "air",
      path: "current.us_aqi", display: "chart", refreshMinutes: 15,
      operationId: crypto.randomUUID() })).rejects.toThrow();
    await expect(widgets.createApiWidget("owner-a", { name: "Invalid list", adapter: "weather",
      path: "current.temperature_2m", display: "list", refreshMinutes: 15,
      operationId: crypto.randomUUID() })).rejects.toThrow();
    await expect(widgets.createApiWidget("owner-a", { name: "Invalid scalar", adapter: "weather",
      path: "daily.temperature_2m_max", display: "number", refreshMinutes: 15,
      operationId: crypto.randomUUID() })).rejects.toThrow();
    const chart = await widgets.createApiWidget("owner-a", { name: "Forecast trend", adapter: "weather",
      path: "daily.temperature_2m_max", display: "chart", refreshMinutes: 15,
      operationId: crypto.randomUUID() });
    expect(chart.value.display).toBe("chart");
    expect(await widgets.readApiWidget("owner-b", created.value.id)).toBeNull();
    const response = await widgets.readApiWidget("owner-a", created.value.id);
    expect(["blocked", "cached", "live", "stale", "error"]).toContain(response?.status);
    expect((await widgets.listApiWidgets("owner-b")).some((item) => item.id === created.value.id)).toBe(false);
  }, 120000);

  it("keeps market source, unit and time with derived widgets", async () => {
    const [widgets, dashboard, { getDb }] = await Promise.all([
      import("../../src/modules/collections/api-widgets"), import("../../src/modules/dashboard/service"),
      import("../../src/core/db/client"),
    ]);
    const previousKey = process.env.ARZHAAM_APP_KEY;
    delete process.env.ARZHAAM_APP_KEY;
    const timestamp = new Date(Date.now() - 60000).toISOString().replace(/Z$/, "");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ api: "nerkhara/v1", items: [
      { id: "usd", unit: "IRT", price: 100, updated_utc: timestamp, stale: false },
      { id: "gold-18k", unit: "IRT", price: 200, updated_utc: timestamp, stale: false },
      { id: "usdt", unit: "IRT", price: 101, updated_utc: timestamp, stale: false },
    ] }), { status: 200 })));
    try {
      await getDb().collection("quoteCache").updateMany({ provider: "nerkhara" },
        { $set: { fetchedAt: new Date(0) } });
      const ownerId = `market-attribution-${crypto.randomUUID()}`;
      const created = await widgets.createApiWidget(ownerId, { name: "Market USD",
        adapter: "market", path: "quotes.usd.value", display: "number", refreshMinutes: 15,
        operationId: crypto.randomUUID() });
      const first = await widgets.readApiWidget(ownerId, created.value.id);
      expect(first).toMatchObject({ status: "live", value: "100", cachedProviderId: "nerkhara",
        cachedUnit: "IRT / USD" });
      expect(first?.cachedSourceTimestamp).toBeTruthy();
      const cached = await widgets.readApiWidget(ownerId, created.value.id);
      expect(cached).toMatchObject({ status: "cached", value: "100", cachedProviderId: "nerkhara",
        cachedUnit: "IRT / USD" });
      expect(await dashboard.widgetData(ownerId, "market")).toMatchObject({ status: "ready",
        source: { label: "NerkhAra", url: "https://nerkhara.com" } });
    } finally { vi.unstubAllGlobals();
      if (previousKey === undefined) delete process.env.ARZHAAM_APP_KEY;
      else process.env.ARZHAAM_APP_KEY = previousKey; }
  }, 120000);

  it("runs an automation once from a real task event and keeps its history private", async () => {
    const [automation, dashboard, tasks, { getDb }] = await Promise.all([
      import("../../src/modules/automations/service"), import("../../src/modules/dashboard/service"),
      import("../../src/modules/tasks/service"), import("../../src/core/db/client"),
    ]);
    while (await automation.processOneAutomationEvent()) { /* drain prior fixture events */ }
    const current = await dashboard.dashboardConfig("owner-a");
    await dashboard.saveDashboard("owner-a", { widgets: current.widgets,
      enabledModules: [...new Set([...current.enabledModules, "F05"])],
      expectedVersion: current.version, operationId: crypto.randomUUID() });
    const rule = await automation.createRule("owner-a", { name: "Celebrate task", trigger: "task.done",
      condition: { minAmount: null }, action: { kind: "notify", title: "Task finished" },
      cooldownSeconds: 0, operationId: crypto.randomUUID() });
    const task = await tasks.createTask("owner-a", { title: "Automation task", operationId: crypto.randomUUID() });
    await tasks.updateTask("owner-a", task.value.id, { status: "done", expectedVersion: task.value.version,
      operationId: crypto.randomUUID() });
    const countBefore = await getDb().collection("automationEvents").countDocuments({ ownerId: "owner-a",
      sourceRef: `task:${task.value.id}` });
    await automation.emitAutomationEvent("owner-a", "task.done", `task:${task.value.id}`, 2,
      new ObjectId(task.value.id));
    expect(await getDb().collection("automationEvents").countDocuments({ ownerId: "owner-a",
      sourceRef: `task:${task.value.id}` })).toBe(countBefore);
    while (await automation.processOneAutomationEvent()) { /* process owned due events */ }
    expect((await automation.automationOverview("owner-a")).runs.some((run) =>
      run.ruleId === rule.value.id && run.status === "done")).toBe(true);
    expect(await getDb().collection("notifications").countDocuments({ ownerId: "owner-a",
      kind: "automation", title: "Task finished" })).toBe(1);
    expect((await automation.automationOverview("owner-b")).rules.some((item) => item.id === rule.value.id)).toBe(false);
  }, 120000);

  it("skips a rule while its module is disabled and leases one event to one worker", async () => {
    const [automation, dashboard, tasks, { getDb }] = await Promise.all([
      import("../../src/modules/automations/service"), import("../../src/modules/dashboard/service"),
      import("../../src/modules/tasks/service"), import("../../src/core/db/client"),
    ]);
    const ownerId = `automation-worker-${crypto.randomUUID()}`;
    await getDb().collection<{ _id: string; name: string; email: string; emailVerified: boolean }>("user")
      .insertOne({ _id: ownerId, name: "Automation QA",
      email: `${ownerId}@example.test`, emailVerified: true });
    while (await automation.processOneAutomationEvent()) { /* drain prior fixture events */ }
    const title = `Module rule ${crypto.randomUUID().slice(0, 8)}`;
    const rule = await automation.createRule(ownerId, { name: title, trigger: "task.done",
      condition: { minAmount: null }, action: { kind: "notify", title },
      cooldownSeconds: 0, operationId: crypto.randomUUID() });
    const enabled = await dashboard.dashboardConfig(ownerId);
    await dashboard.saveDashboard(ownerId, { widgets: enabled.widgets,
      enabledModules: enabled.enabledModules.filter((id) => id !== "F05"),
      expectedVersion: enabled.version, operationId: crypto.randomUUID() });
    const first = await tasks.createTask(ownerId, { title: "Disabled module source", operationId: crypto.randomUUID() });
    await tasks.updateTask(ownerId, first.value.id, { status: "done", expectedVersion: first.value.version,
      operationId: crypto.randomUUID() });
    while (await automation.processOneAutomationEvent()) { /* process disabled event */ }
    expect((await automation.automationOverview(ownerId)).runs.some((run) =>
      run.ruleId === rule.value.id && run.status === "skipped" && run.message === "MODULE_DISABLED")).toBe(true);
    expect(await getDb().collection("notifications").countDocuments({ ownerId, title })).toBe(0);
    const disabled = await dashboard.dashboardConfig(ownerId);
    await dashboard.saveDashboard(ownerId, { widgets: disabled.widgets,
      enabledModules: [...disabled.enabledModules, "F05"], expectedVersion: disabled.version,
      operationId: crypto.randomUUID() });
    const second = await tasks.createTask(ownerId, { title: "Enabled module source", operationId: crypto.randomUUID() });
    await tasks.updateTask(ownerId, second.value.id, { status: "done", expectedVersion: second.value.version,
      operationId: crypto.randomUUID() });
    const claimed = await Promise.all([automation.processOneAutomationEvent(), automation.processOneAutomationEvent()]);
    expect(claimed.filter(Boolean)).toHaveLength(1);
    expect(await getDb().collection("notifications").countDocuments({ ownerId, title })).toBe(1);
    const changed = await tasks.createTask(ownerId, { title: "Changed task source", operationId: crypto.randomUUID() });
    const oldDone = await tasks.updateTask(ownerId, changed.value.id, { status: "done",
      expectedVersion: changed.value.version, operationId: crypto.randomUUID() });
    const reopened = await tasks.updateTask(ownerId, changed.value.id, { status: "open",
      expectedVersion: oldDone.value.version, operationId: crypto.randomUUID() });
    await tasks.updateTask(ownerId, changed.value.id, { status: "done",
      expectedVersion: reopened.value.version, operationId: crypto.randomUUID() });
    while (await automation.processOneAutomationEvent()) { /* drain both task versions */ }
    expect(await getDb().collection("automationEvents").findOne({ ownerId,
      sourceRef: `task:${changed.value.id}`, sourceVersion: oldDone.value.version }))
      .toMatchObject({ status: "done", lastErrorCode: "SOURCE_CHANGED_OR_OWNER_MISSING" });
    expect((await automation.automationOverview(ownerId)).runs.filter((run) =>
      run.ruleId === rule.value.id && run.status === "done")).toHaveLength(2);
    expect(await getDb().collection("notifications").countDocuments({ ownerId, title })).toBe(2);
  }, 120000);

  it("drops a queued market alert after the owner disables its source alert", async () => {
    const [automation, market, { getDb }] = await Promise.all([
      import("../../src/modules/automations/service"), import("../../src/modules/market/service"),
      import("../../src/core/db/client"),
    ]);
    const ownerId = `market-worker-${crypto.randomUUID()}`;
    await getDb().collection<{ _id: string; name: string; email: string; emailVerified: boolean }>("user")
      .insertOne({ _id: ownerId, name: "Market QA",
      email: `${ownerId}@example.test`, emailVerified: true });
    const alert = await market.createAlert(ownerId, { symbol: "usd", direction: "above",
      threshold: "50000", operationId: crypto.randomUUID() });
    await automation.createRule(ownerId, { name: "Market QA rule", trigger: "market.alert",
      condition: { minAmount: null }, action: { kind: "notify", title: "Market QA notification" },
      cooldownSeconds: 0, operationId: crypto.randomUUID() });
    const sourceRef = `priceAlert:${alert.value.id}`;
    await automation.emitAutomationEvent(ownerId, "market.alert", sourceRef, Date.now(), null,
      { amount: "60000" });
    await market.changeAlert(ownerId, alert.value.id, { active: false,
      expectedVersion: alert.value.version, operationId: crypto.randomUUID() });
    while (await automation.processOneAutomationEvent()) { /* process disabled source */ }
    expect(await getDb().collection("automationEvents").findOne({ ownerId, sourceRef }))
      .toMatchObject({ status: "done", lastErrorCode: "SOURCE_CHANGED_OR_OWNER_MISSING" });
    expect(await getDb().collection("notifications").countDocuments({ ownerId,
      title: "Market QA notification" })).toBe(0);
  }, 120000);

  it("recovers an expired automation lease, accepts Persian amounts and caps actions per owner hour", async () => {
    const [automation, market, { getDb }] = await Promise.all([
      import("../../src/modules/automations/service"), import("../../src/modules/market/service"),
      import("../../src/core/db/client"),
    ]);
    while (await automation.processOneAutomationEvent()) { /* drain prior fixtures */ }
    const ownerId = `automation-rate-${crypto.randomUUID()}`;
    await getDb().collection<{ _id: string; name: string; email: string; emailVerified: boolean }>("user")
      .insertOne({ _id: ownerId, name: "Rate QA", email: `${ownerId}@example.test`, emailVerified: true });
    const title = `Rate alert ${crypto.randomUUID().slice(0, 8)}`;
    const rule = await automation.createRule(ownerId, { name: "Persian threshold", trigger: "market.alert",
      condition: { minAmount: "۵۰٬۰۰۰" }, action: { kind: "notify", title },
      cooldownSeconds: 0, operationId: crypto.randomUUID() });
    expect(rule.value.condition.minAmount).toBe("50000");
    const alert = await market.createAlert(ownerId, { symbol: "usd", direction: "above",
      threshold: "50000", operationId: crypto.randomUUID() });
    const now = new Date();
    const hour = new Date(now); hour.setUTCMinutes(0, 0, 0);
    await getDb().collection("automationRateBuckets").insertOne({ _id: new ObjectId(), ownerId,
      hour, used: 59, expiresAt: new Date(hour.getTime() + 48 * 3600000), createdAt: now,
      updatedAt: now, schemaVersion: 1 });
    const sourceRef = `priceAlert:${alert.value.id}`;
    await automation.emitAutomationEvent(ownerId, "market.alert", sourceRef, now.getTime(), null,
      { amount: "۶۰٬۰۰۰" }, now);
    const first = await getDb().collection("automationEvents").findOne({ ownerId, sourceRef,
      sourceVersion: now.getTime() });
    expect(first).not.toBeNull();
    await getDb().collection("automationEvents").updateOne({ _id: first!._id },
      { $set: { status: "leased", leaseUntil: new Date(now.getTime() - 1000) } });
    expect(await automation.processOneAutomationEvent(new Date(now.getTime() + 1000))).toBe(true);
    expect(await getDb().collection("notifications").countDocuments({ ownerId, title })).toBe(1);
    expect((await getDb().collection("automationRateBuckets").findOne({ ownerId, hour }))?.used).toBe(60);
    await getDb().collection("automationEvents").updateOne({ _id: first!._id },
      { $set: { status: "retry", dueAt: new Date(now.getTime() - 1000), leaseUntil: null } });
    expect(await automation.processOneAutomationEvent(new Date(now.getTime() + 2000))).toBe(true);
    expect(await getDb().collection("notifications").countDocuments({ ownerId, title })).toBe(1);
    expect((await getDb().collection("automationRateBuckets").findOne({ ownerId, hour }))?.used).toBe(60);
    await automation.emitAutomationEvent(ownerId, "market.alert", sourceRef, now.getTime() + 3, null,
      { amount: "۷۰٬۰۰۰" }, new Date(now.getTime() + 3000));
    expect(await automation.processOneAutomationEvent(new Date(now.getTime() + 4000))).toBe(true);
    expect((await automation.automationOverview(ownerId)).runs.some((run) =>
      run.ruleId === rule.value.id && run.status === "skipped" && run.message === "RATE_LIMITED")).toBe(true);
    expect(await getDb().collection("notifications").countDocuments({ ownerId, title })).toBe(1);
  }, 120000);

  it("previews editable goal steps and reapplying dates never duplicates tasks", async () => {
    const [goals, plans, { getDb }] = await Promise.all([
      import("../../src/modules/goals/service"), import("../../src/modules/goals/action-plan"),
      import("../../src/core/db/client"),
    ]);
    const goal = await goals.createGoalWithTask("owner-a", { title: "Plan reading", description: "",
      taskTitle: "Start reading", operationId: crypto.randomUUID() });
    const preview = await plans.previewGoalPlan("owner-a", goal.goalId, { startDate: "2026-12-10",
      endDate: "2026-12-31", cadence: "weekly", title: "Read ten pages" });
    expect(preview.steps.map((item) => item.date)).toEqual(["2026-12-10", "2026-12-17", "2026-12-24", "2026-12-31"]);
    const steps = preview.steps.map((item, index) => ({ date: item.date, title: `Read ${index + 1}` }));
    await expect(plans.applyGoalPlan("owner-b", goal.goalId, { steps,
      operationId: crypto.randomUUID() })).rejects.toThrow("GOAL_NOT_FOUND");
    await plans.applyGoalPlan("owner-a", goal.goalId, { steps, operationId: crypto.randomUUID() });
    await plans.applyGoalPlan("owner-a", goal.goalId, { steps, operationId: crypto.randomUUID() });
    expect(await getDb().collection("tasks").countDocuments({ ownerId: "owner-a", goalId: new ObjectId(goal.goalId),
      planSourceRef: { $exists: true } })).toBe(4);
  }, 120000);

  it("edits applied goal steps without duplicating sources or rewriting completed progress", async () => {
    const [goals, plans, tasks, progress, { getDb }] = await Promise.all([
      import("../../src/modules/goals/service"), import("../../src/modules/goals/action-plan"),
      import("../../src/modules/tasks/service"), import("../../src/modules/goals/manage"),
      import("../../src/core/db/client"),
    ]);
    const ownerId = `goal-plan-${crypto.randomUUID()}`;
    const goal = await goals.createGoalWithTask(ownerId, { title: "Read weekly", description: "",
      taskTitle: "Start reading", operationId: crypto.randomUUID() });
    await progress.updateGoal(ownerId, goal.goalId, { startDate: "2026-12-10", endDate: "2026-12-31",
      expectedVersion: 1, operationId: crypto.randomUUID() });
    await expect(progress.updateGoal(ownerId, goal.goalId, { startDate: "2027-01-01",
      expectedVersion: 2, operationId: crypto.randomUUID() })).rejects.toThrow("DATE_ORDER");
    await expect(progress.updateGoal(ownerId, goal.goalId, { endDate: "2026-02-31",
      expectedVersion: 2, operationId: crypto.randomUUID() })).rejects.toThrow();
    const first = await plans.applyGoalPlan(ownerId, goal.goalId, { steps: [
      { date: "2026-12-10", title: "Read chapter one" },
      { date: "2026-12-17", title: "Read chapter two" },
    ], operationId: crypto.randomUUID() });
    const [step, other] = first.value.tasks;
    expect(await plans.listGoalPlanSteps(ownerId, goal.goalId)).toHaveLength(2);
    await expect(plans.listGoalPlanSteps("owner-b", goal.goalId)).rejects.toThrow("GOAL_NOT_FOUND");
    await expect(plans.editGoalPlanStep("owner-b", goal.goalId, step.id, { date: "2026-12-11",
      title: "Stolen", expectedVersion: step.version, operationId: crypto.randomUUID() }))
      .rejects.toThrow("GOAL_NOT_FOUND");
    const operationId = crypto.randomUUID();
    const edited = await plans.editGoalPlanStep(ownerId, goal.goalId, step.id, { date: "2026-12-11",
      title: "Read revised chapter", expectedVersion: step.version, operationId });
    expect(edited.value).toMatchObject({ id: step.id, dueDate: "2026-12-11", title: "Read revised chapter" });
    expect((await plans.editGoalPlanStep(ownerId, goal.goalId, step.id, { date: "2026-12-11",
      title: "Read revised chapter", expectedVersion: step.version, operationId })).replayed).toBe(true);
    await expect(plans.editGoalPlanStep(ownerId, goal.goalId, step.id, { date: "2026-12-12",
      title: "Stale", expectedVersion: step.version, operationId: crypto.randomUUID() }))
      .rejects.toThrow("VERSION_CONFLICT");
    await expect(plans.editGoalPlanStep(ownerId, goal.goalId, step.id, { date: other.dueDate!,
      title: "Duplicate", expectedVersion: edited.value.version, operationId: crypto.randomUUID() }))
      .rejects.toThrow("PLAN_DATE_CONFLICT");
    await expect(plans.editGoalPlanStep(ownerId, goal.goalId, step.id, { date: "2027-01-01",
      title: "Out of range", expectedVersion: edited.value.version, operationId: crypto.randomUUID() }))
      .rejects.toThrow("STEP_OUTSIDE_GOAL_DATES");
    await expect(tasks.updateTask(ownerId, step.id, { dueDate: "2026-12-12",
      expectedVersion: edited.value.version, operationId: crypto.randomUUID() }))
      .rejects.toThrow("PLAN_STEP_EDIT_REQUIRES_PLAN");
    await plans.applyGoalPlan(ownerId, goal.goalId, { steps: [
      { date: "2026-12-10", title: "Original date" }, { date: "2026-12-11", title: "Moved date" },
    ], operationId: crypto.randomUUID() });
    expect(await getDb().collection("tasks").countDocuments({ ownerId,
      goalId: new ObjectId(goal.goalId), planSourceRef: { $exists: true } })).toBe(2);
    const completed = await tasks.updateTask(ownerId, step.id, { status: "done",
      expectedVersion: edited.value.version, operationId: crypto.randomUUID() });
    expect(await progress.goalProgress(ownerId, goal.goalId)).toBe("1");
    await expect(plans.editGoalPlanStep(ownerId, goal.goalId, step.id, { date: "2026-12-12",
      title: "Move completed", expectedVersion: completed.value.version, operationId: crypto.randomUUID() }))
      .rejects.toThrow("PLAN_STEP_NOT_OPEN");
    const reopened = await tasks.updateTask(ownerId, step.id, { status: "open",
      expectedVersion: completed.value.version, operationId: crypto.randomUUID() });
    expect(await progress.goalProgress(ownerId, goal.goalId)).toBe("0");
    const movedAgain = await plans.editGoalPlanStep(ownerId, goal.goalId, step.id, { date: "2026-12-12",
      title: "Read after reopening", expectedVersion: reopened.value.version, operationId: crypto.randomUUID() });
    expect(movedAgain.value.id).toBe(step.id);
    expect((await plans.listGoalPlanSteps(ownerId, goal.goalId)).map((item) => item.dueDate))
      .toEqual(["2026-12-12", "2026-12-17"]);
  }, 120000);

  it("generates one next recurring task at Gregorian month end", async () => {
    const [tasks, { getDb }] = await Promise.all([
      import("../../src/modules/tasks/service"), import("../../src/core/db/client"),
    ]);
    const created = await tasks.createTask("owner-a", { title: "Month end task", dueDate: "2026-01-31",
      recurrence: { calendar: "gregorian", frequency: "monthly", interval: 1, weekdays: [],
        monthEndPolicy: "last-day", untilDate: "2026-04-30" }, operationId: crypto.randomUUID() });
    expect(created.value.recurrenceId).toBeTruthy();
    const done = await tasks.updateTask("owner-a", created.value.id, { status: "done",
      expectedVersion: created.value.version, operationId: crypto.randomUUID() });
    const next = await getDb().collection<{ dueDate: string; version: number }>("tasks")
      .findOne({ ownerId: "owner-a", recurrenceId: new ObjectId(created.value.recurrenceId!),
        dueDate: "2026-02-28" });
    expect(next).toBeTruthy();
    await tasks.updateTask("owner-a", created.value.id, { status: "open", expectedVersion: done.value.version,
      operationId: crypto.randomUUID() });
    const again = await getDb().collection<{ version: number }>("tasks").findOne({ _id: new ObjectId(created.value.id) });
    await tasks.updateTask("owner-a", created.value.id, { status: "done", expectedVersion: again!.version,
      operationId: crypto.randomUUID() });
    expect(await getDb().collection("tasks").countDocuments({ ownerId: "owner-a",
      recurrenceId: new ObjectId(created.value.recurrenceId!), dueDate: "2026-02-28" })).toBe(1);
  }, 120000);

  it("edits only the upcoming task recurrence and rejects stale or conflicting dates", async () => {
    const [tasks, { getDb }] = await Promise.all([
      import("../../src/modules/tasks/service"), import("../../src/core/db/client"),
    ]);
    const ownerId = `task-series-${crypto.randomUUID()}`;
    const created = await tasks.createTask(ownerId, { title: "Monthly review",
      dueDate: "2026-01-31", recurrence: { calendar: "gregorian", frequency: "monthly",
        interval: 1, weekdays: [], monthEndPolicy: "last-day", untilDate: "2026-05-31" },
      operationId: crypto.randomUUID() });
    await tasks.updateTask(ownerId, created.value.id, { status: "done",
      expectedVersion: created.value.version, operationId: crypto.randomUUID() });
    const next = await getDb().collection<{ _id: ObjectId; dueDate: string; version: number }>("tasks")
      .findOne({ ownerId, recurrenceId: new ObjectId(created.value.recurrenceId!), dueDate: "2026-02-28" });
    expect(next).toBeTruthy();
    const recurrence = await tasks.taskRecurrenceFor(ownerId, created.value.recurrenceId);
    expect(recurrence?.active).toBe(true);
    expect(await tasks.taskRecurrenceFor("owner-b", created.value.recurrenceId)).toBeNull();
    await expect(tasks.updateTask(ownerId, next!._id.toHexString(), { dueDate: "2026-03-31",
      expectedVersion: next!.version, operationId: crypto.randomUUID() }))
      .rejects.toThrow("RECURRENCE_EDIT_REQUIRES_SERIES");
    const input = { startDate: "2026-03-31", calendar: "gregorian", frequency: "monthly",
      interval: 1, weekdays: [], monthEndPolicy: "last-day", untilDate: "2026-05-31",
      expectedTaskVersion: next!.version, expectedRecurrenceVersion: recurrence!.version,
      operationId: crypto.randomUUID() };
    await expect(tasks.editTaskRecurrence(ownerId, next!._id.toHexString(), {
      ...input, startDate: "2026-01-31", operationId: crypto.randomUUID(),
    })).rejects.toThrow("SERIES_DATE_CONFLICT");
    await expect(tasks.editTaskRecurrence("owner-b", next!._id.toHexString(), input))
      .rejects.toThrow("TASK_NOT_FOUND_OR_CONFLICT");
    const edited = await tasks.editTaskRecurrence(ownerId, next!._id.toHexString(), input);
    expect((await tasks.editTaskRecurrence(ownerId, next!._id.toHexString(), input)).replayed).toBe(true);
    expect(edited.value.task.dueDate).toBe("2026-03-31");
    expect(edited.value.recurrence).toMatchObject({ startDate: "2026-03-31", version: 2 });
    await expect(tasks.editTaskRecurrence(ownerId, next!._id.toHexString(), {
      ...input, operationId: crypto.randomUUID(),
    })).rejects.toThrow("TASK_NOT_FOUND_OR_CONFLICT");
    await tasks.updateTask(ownerId, next!._id.toHexString(), { status: "done",
      expectedVersion: edited.value.task.version, operationId: crypto.randomUUID() });
    const history = await getDb().collection<{ dueDate: string; status: string }>("tasks")
      .find({ ownerId, recurrenceId: new ObjectId(created.value.recurrenceId!) })
      .sort({ dueDate: 1 }).toArray();
    expect(history.map((task) => [task.dueDate, task.status])).toEqual([
      ["2026-01-31", "done"], ["2026-03-31", "done"], ["2026-04-30", "open"],
    ]);
    const third = await getDb().collection<{ _id: ObjectId; version: number }>("tasks")
      .findOne({ ownerId, recurrenceId: new ObjectId(created.value.recurrenceId!), dueDate: "2026-04-30" });
    const currentRule = await tasks.taskRecurrenceFor(ownerId, created.value.recurrenceId);
    await expect(tasks.editTaskRecurrence(ownerId, third!._id.toHexString(), {
      ...input, startDate: "2026-02-28", expectedTaskVersion: third!.version,
      expectedRecurrenceVersion: currentRule!.version, operationId: crypto.randomUUID(),
    })).rejects.toThrow("SERIES_ORDER_CONFLICT");
    expect(await getDb().collection("tasks").countDocuments({ ownerId,
      recurrenceId: new ObjectId(created.value.recurrenceId!) })).toBe(3);
  }, 120000);

  it("serializes a recurring task completion against a simultaneous series edit", async () => {
    const [tasks, { getDb }] = await Promise.all([
      import("../../src/modules/tasks/service"), import("../../src/core/db/client"),
    ]);
    const ownerId = `task-race-${crypto.randomUUID()}`;
    const created = await tasks.createTask(ownerId, { title: "Race meeting",
      dueDate: "2027-01-31", recurrence: { calendar: "gregorian", frequency: "monthly",
        interval: 1, weekdays: [], monthEndPolicy: "last-day", untilDate: "2027-04-30" },
      operationId: crypto.randomUUID() });
    const completionInput = { status: "done" as const, expectedVersion: created.value.version,
      operationId: crypto.randomUUID() };
    const editInput = { startDate: "2027-02-01", calendar: "gregorian" as const,
      frequency: "monthly" as const, interval: 1, weekdays: [], monthEndPolicy: "last-day" as const,
      untilDate: "2027-04-30", expectedTaskVersion: created.value.version,
      expectedRecurrenceVersion: 1, operationId: crypto.randomUUID() };
    const outcomes = await Promise.allSettled([
      tasks.updateTask(ownerId, created.value.id, completionInput),
      tasks.editTaskRecurrence(ownerId, created.value.id, editInput),
    ]);
    expect(outcomes.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const winner = outcomes.findIndex((result) => result.status === "fulfilled");
    const documents = await getDb().collection<{ dueDate: string; status: string; version: number }>("tasks")
      .find({ ownerId, recurrenceId: new ObjectId(created.value.recurrenceId!) }).sort({ dueDate: 1 }).toArray();
    const rule = await tasks.taskRecurrenceFor(ownerId, created.value.recurrenceId);
    if (winner === 0) {
      expect(documents.map((task) => [task.dueDate, task.status])).toEqual([
        ["2027-01-31", "done"], ["2027-02-28", "open"],
      ]);
      expect(rule?.version).toBe(1);
      expect((await tasks.updateTask(ownerId, created.value.id, completionInput)).replayed).toBe(true);
    } else {
      expect(documents.map((task) => [task.dueDate, task.status])).toEqual([["2027-02-01", "open"]]);
      expect(rule).toMatchObject({ startDate: "2027-02-01", version: 2 });
      expect((await tasks.editTaskRecurrence(ownerId, created.value.id, editInput)).replayed).toBe(true);
    }
    expect(new Set(documents.map((task) => task.dueDate)).size).toBe(documents.length);
    expect(await getDb().collection("operationReceipts").countDocuments({ ownerId,
      kind: { $in: ["task.update", "task.recurrence.edit"] } })).toBe(1);
  }, 120000);

  it("archives and restores a task without leaving an undefined archive field", async () => {
    const [tasks, { getDb }] = await Promise.all([
      import("../../src/modules/tasks/service"), import("../../src/core/db/client"),
    ]);
    const ownerId = `task-archive-${crypto.randomUUID()}`;
    const created = await tasks.createTask(ownerId, { title: "Archive me", operationId: crypto.randomUUID() });
    const archived = await tasks.updateTask(ownerId, created.value.id, {
      archived: true, expectedVersion: created.value.version, operationId: crypto.randomUUID(),
    });
    expect(archived.value.archivedAt).toBeTruthy();
    const restored = await tasks.updateTask(ownerId, created.value.id, {
      archived: false, expectedVersion: archived.value.version, operationId: crypto.randomUUID(),
    });
    expect(restored.value.archivedAt).toBeNull();
    const document = await getDb().collection("tasks").findOne({ _id: new ObjectId(created.value.id), ownerId });
    expect(Object.hasOwn(document!, "archivedAt")).toBe(false);
  }, 120000);

  it("keeps child tasks and checklist state owned and detaches children when the parent is deleted", async () => {
    const [tasks, { getDb }] = await Promise.all([
      import("../../src/modules/tasks/service"), import("../../src/core/db/client"),
    ]);
    const ownerId = `task-hierarchy-${crypto.randomUUID()}`;
    const parent = await tasks.createTask(ownerId, { title: "Parent work", operationId: crypto.randomUUID() });
    const checklistId = crypto.randomUUID();
    const child = await tasks.createTask(ownerId, { title: "Child work", parentId: parent.value.id,
      checklist: [{ id: checklistId, title: "First step", done: false }], operationId: crypto.randomUUID() });
    await expect(tasks.createTask("owner-b", { title: "Unauthorized child", parentId: parent.value.id,
      operationId: crypto.randomUUID() })).rejects.toThrow("PARENT_NOT_FOUND");
    const checked = await tasks.updateTask(ownerId, child.value.id, {
      checklist: [{ id: checklistId, title: "First step", done: true }],
      expectedVersion: child.value.version, operationId: crypto.randomUUID(),
    });
    expect(checked.value.checklist[0].done).toBe(true);
    await tasks.deleteTask(ownerId, parent.value.id, parent.value.version, crypto.randomUUID());
    const surviving = await getDb().collection<{ parentId: ObjectId | null; checklist: { done: boolean }[] }>("tasks")
      .findOne({ _id: new ObjectId(child.value.id), ownerId, deletedAt: { $exists: false } });
    expect(surviving?.parentId).toBeNull();
    expect(surviving?.checklist[0].done).toBe(true);
  }, 120000);

  it("keeps push subscriptions owner scoped and defers external delivery during quiet hours", async () => {
    const [{ getDb }, push, notices, webpush] = await Promise.all([
      import("../../src/core/db/client"), import("../../src/modules/notifications/push"),
      import("../../src/modules/notifications/service"), import("web-push"),
    ]);
    const keys = webpush.generateVAPIDKeys();
    process.env.VAPID_PUBLIC_KEY = keys.publicKey;
    process.env.VAPID_PRIVATE_KEY = keys.privateKey;
    process.env.VAPID_SUBJECT = "mailto:lifeos@example.test";
    expect(push.approvedPushEndpoint("http://localhost/private")).toBe(false);
    expect(push.approvedPushEndpoint("https://127.0.0.1/private")).toBe(false);
    expect(push.approvedPushEndpoint("https://fcm.googleapis.com/fcm/send/test")).toBe(true);
    expect(push.quietReleaseAt(new Date("2026-01-01T20:30:00Z"), "22:00", "07:00", "Asia/Tehran")?.toISOString())
      .toBe("2026-01-02T03:30:00.000Z");
    expect(push.quietReleaseAt(new Date("2026-01-01T12:00:00Z"), "22:00", "07:00", "Asia/Tehran"))
      .toBeNull();
    const endpoint = "https://fcm.googleapis.com/fcm/send/owner-a-test";
    await push.registerPushSubscription("owner-a", { endpoint, keys: { p256dh: "test_public_key_123", auth: "test_auth_123" } });
    expect((await push.removePushSubscription("owner-b", { endpoint })).removed).toBe(false);
    await notices.setNotificationPreferences("owner-a", { quietStart: "22:00", quietEnd: "07:00",
      hideSensitive: true, inAppEnabled: true, pushEnabled: true });
    const id = new ObjectId();
    const now = new Date();
    await notices.notificationCollection().insertOne({ _id: id, ownerId: "owner-a", eventId: `push-test:${id}`,
      kind: "reminder", title: "Private title", message: "Private body", readAt: null,
      createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 });
    for (let count = 0; count < 200 && await push.queueOnePushNotification(now); count++) { /* drain earlier notices */ }
    expect(await getDb().collection("pushDeliveries").countDocuments({ ownerId: "owner-a", notificationId: id })).toBe(1);
    expect(await getDb().collection("pushDeliveries").countDocuments({ ownerId: "owner-b", notificationId: id })).toBe(0);
    expect((await notices.notificationCollection().findOne({ _id: id }))?.pushQueuedAt).toBeTruthy();
    await notices.setNotificationPreferences("owner-a", { quietStart: null, quietEnd: null,
      hideSensitive: true, inAppEnabled: true, pushEnabled: true,
      channels: { reminders: true, goals: true, finance: true, market: false, automation: true } });
    const marketId = new ObjectId();
    await notices.notificationCollection().insertOne({ _id: marketId, ownerId: "owner-a", eventId: `push-market-test:${marketId}`,
      kind: "market.alert", title: "Market", message: "Value", readAt: null,
      createdAt: new Date(), updatedAt: new Date(), version: 1, schemaVersion: 1 });
    for (let count = 0; count < 10 && await push.queueOnePushNotification(); count++) { /* enqueue pending notices */ }
    expect(await getDb().collection("pushDeliveries").countDocuments({ notificationId: marketId })).toBe(0);
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    delete process.env.VAPID_SUBJECT;
  }, 120000);

  it("defers push while a quiet app mode is active and wakes it on normal mode", async () => {
    const [{ getDb }, push, notices, modes, webpush] = await Promise.all([
      import("../../src/core/db/client"), import("../../src/modules/notifications/push"),
      import("../../src/modules/notifications/service"), import("../../src/modules/modes/service"), import("web-push"),
    ]);
    const keys = webpush.generateVAPIDKeys();
    process.env.VAPID_PUBLIC_KEY = keys.publicKey;
    process.env.VAPID_PRIVATE_KEY = keys.privateKey;
    process.env.VAPID_SUBJECT = "mailto:lifeos@example.test";
    try {
      await notices.setNotificationPreferences("owner-a", { quietStart: null, quietEnd: null,
        hideSensitive: true, inAppEnabled: true, pushEnabled: true });
      await push.registerPushSubscription("owner-a", { endpoint: "https://fcm.googleapis.com/fcm/send/quiet-mode-test",
        keys: { p256dh: "test_public_key_123", auth: "test_auth_123" } });
      await modes.modeAction("owner-a", "study", { action: "activate", operationId: crypto.randomUUID() });
      const now = new Date();
      const id = new ObjectId();
      await notices.notificationCollection().insertOne({ _id: id, ownerId: "owner-a", eventId: `mode-test:${id}`,
        kind: "reminder", title: "Quiet mode reminder", message: "Private body", readAt: null,
        createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 });
      for (let count = 0; count < 200 && !(await notices.notificationCollection().findOne({ _id: id }))?.pushQueuedAt; count++)
        await push.queueOnePushNotification(now);
      const delivery = await getDb().collection<{ notificationId: ObjectId; deferredByMode: boolean; runAt: Date }>("pushDeliveries")
        .findOne({ notificationId: id, deferredByMode: true });
      expect(delivery).toBeTruthy();
      expect(delivery!.runAt.getTime()).toBeGreaterThan(now.getTime());
      await modes.modeAction("owner-a", "default", { action: "activate", operationId: crypto.randomUUID() });
      const woken = await getDb().collection("pushDeliveries").findOne({ notificationId: id, deferredByMode: false });
      expect(woken?.runAt.getTime()).toBeLessThanOrEqual(Date.now());
      expect(await notices.notificationCollection().countDocuments({ _id: id })).toBe(1);
    } finally {
      delete process.env.VAPID_PUBLIC_KEY;
      delete process.env.VAPID_PRIVATE_KEY;
      delete process.env.VAPID_SUBJECT;
    }
  }, 120000);

  it("converts a captured expense to one owned financial transaction", async () => {
    const [{ getDb }, inbox, finance] = await Promise.all([
      import("../../src/core/db/client"), import("../../src/modules/inbox/service"),
      import("../../src/modules/finance/service"),
    ]);
    const account = await finance.createAccount("owner-a", { name: "Capture wallet", currency: "IRT",
      openingBalance: "100000", operationId: crypto.randomUUID() });
    const captured = await inbox.captureInbox("owner-a", { kind: "expense", content: "Lunch",
      operationId: crypto.randomUUID() });
    const input = { targetType: "expense", title: "Lunch", accountId: account.value.id, amount: "25000",
      category: "Food", expectedVersion: captured.value.version, operationId: crypto.randomUUID() };
    await expect(inbox.convertInbox("owner-b", captured.value.id, input)).rejects.toThrow("INBOX_NOT_FOUND");
    const first = await inbox.convertInbox("owner-a", captured.value.id, input);
    const again = await inbox.convertInbox("owner-a", captured.value.id, { ...input, operationId: crypto.randomUUID() });
    expect(again.value.alreadyConverted).toBe(true);
    expect(again.value.id).toBe(first.value.id);
    expect(await getDb().collection("financialTransactions").countDocuments({ ownerId: "owner-a",
      sourceRef: `inbox:${captured.value.id}` })).toBe(1);
    expect(await getDb().collection("financialTransactions").countDocuments({ ownerId: "owner-b",
      sourceRef: `inbox:${captured.value.id}` })).toBe(0);
  }, 120000);

  it("keeps multi-step routine entries unique per local day and owner", async () => {
    const [routines, { localDate }, { getDb }] = await Promise.all([
      import("../../src/modules/habits/routines"), import("../../src/core/time/local-date"),
      import("../../src/core/db/client"),
    ]);
    const date = localDate(new Date(), "Asia/Tehran");
    const routine = await routines.createRoutine("owner-a", { title: "Morning routine", steps: ["Water", "Read"],
      activeWeekdays: [0, 1, 2, 3, 4, 5, 6], operationId: crypto.randomUUID() });
    const stepId = routine.value.steps[0].id;
    const input = { date, stepId, completed: true, expectedVersion: 0, operationId: crypto.randomUUID() };
    await expect(routines.updateRoutineStep("owner-b", routine.value.id, input)).rejects.toThrow("ROUTINE_NOT_FOUND");
    const first = await routines.updateRoutineStep("owner-a", routine.value.id, input);
    const replay = await routines.updateRoutineStep("owner-a", routine.value.id, input);
    expect(replay.replayed).toBe(true);
    expect(first.value.completedStepIds).toEqual([stepId]);
    await expect(routines.updateRoutineStep("owner-a", routine.value.id,
      { ...input, operationId: crypto.randomUUID() })).rejects.toThrow("VERSION_CONFLICT");
    expect(await getDb().collection("routineEntries").countDocuments({ ownerId: "owner-a",
      routineId: new ObjectId(routine.value.id), date })).toBe(1);
    expect((await routines.listRoutines("owner-a", date))[0].completedDays).toBe(0);
  }, 120000);

  it("edits future routine steps without rewriting a completed day's snapshot", async () => {
    const [routines, { localDate }] = await Promise.all([
      import("../../src/modules/habits/routines"), import("../../src/core/time/local-date"),
    ]);
    const date = localDate(new Date(), "Asia/Tehran");
    const created = await routines.createRoutine("owner-a", { title: "Daily routine", steps: ["Water", "Read"],
      activeWeekdays: [0, 1, 2, 3, 4, 5, 6], operationId: crypto.randomUUID() });
    const [water, read] = created.value.steps;
    await routines.updateRoutineStep("owner-a", created.value.id, { date, stepId: water.id,
      completed: true, expectedVersion: 0, operationId: crypto.randomUUID() });
    await routines.updateRoutineStep("owner-a", created.value.id, { date, stepId: read.id,
      completed: true, expectedVersion: 1, operationId: crypto.randomUUID() });
    const change = { title: "Better routine", steps: [{ id: water.id, title: "Drink water" },
      { id: null, title: "Walk" }], activeWeekdays: [0, 1, 2, 3, 4, 5, 6],
      expectedVersion: created.value.version, operationId: crypto.randomUUID() };
    await expect(routines.editRoutine("owner-b", created.value.id, change)).rejects.toThrow("ROUTINE_NOT_FOUND_OR_CONFLICT");
    const edited = await routines.editRoutine("owner-a", created.value.id, change);
    expect(edited.value.steps.map((step) => step.title)).toEqual(["Drink water", "Walk"]);
    const today = (await routines.listRoutines("owner-a", date))[0];
    expect(today.title).toBe("Better routine");
    expect(today.steps.map((step) => step.title)).toEqual(["Water", "Read"]);
    expect(today.configuredSteps.map((step) => step.title)).toEqual(["Drink water", "Walk"]);
    expect(today.completedDays).toBe(1);
    expect(today.history[0]).toMatchObject({ date, completed: 2, total: 2, complete: true });
    await routines.updateRoutineStep("owner-a", created.value.id, { date, stepId: read.id,
      completed: false, expectedVersion: today.entryVersion, operationId: crypto.randomUUID() });
    expect((await routines.listRoutines("owner-a", date))[0].completedDays).toBe(0);
  }, 120000);

  it("creates one backlink task from saved note text", async () => {
    const [notes, convert, { getDb }] = await Promise.all([
      import("../../src/modules/notes/service"), import("../../src/modules/notes/convert"),
      import("../../src/core/db/client"),
    ]);
    const note = await notes.createNote("owner-a", { title: "Daily note", body: "- [ ] Send report",
      journalDate: null, tags: [], operationId: crypto.randomUUID() });
    const input = { text: "Send report", expectedVersion: note.value.version, operationId: crypto.randomUUID() };
    await expect(convert.convertNoteSelection("owner-b", note.value.id, input)).rejects.toThrow("NOTE_NOT_FOUND");
    const task = await convert.convertNoteSelection("owner-a", note.value.id, input);
    const again = await convert.convertNoteSelection("owner-a", note.value.id,
      { ...input, operationId: crypto.randomUUID() });
    expect(again.value.id).toBe(task.value.id);
    expect(await getDb().collection("entityLinks").countDocuments({ ownerId: "owner-a",
      sourceId: new ObjectId(note.value.id), targetId: new ObjectId(task.value.id), relationType: "source" })).toBe(1);
    expect(await getDb().collection("tasks").countDocuments({ ownerId: "owner-a",
      noteSourceRef: { $exists: true }, title: "Send report" })).toBe(1);
  }, 120000);

  it("moves one wish into a same-currency shopping list without copying it", async () => {
    const [shopping, { getDb }] = await Promise.all([
      import("../../src/modules/shopping/service"), import("../../src/core/db/client"),
    ]);
    const wishlist = await shopping.createList("owner-a", { title: "Wishes", currency: "IRT",
      kind: "wishlist", operationId: crypto.randomUUID() });
    const destination = await shopping.createList("owner-a", { title: "Groceries", currency: "IRT",
      kind: "shopping", operationId: crypto.randomUUID() });
    const wish = await shopping.createItem("owner-a", wishlist.value.id, { title: "Tea", quantity: "1",
      unit: "pack", estimate: "100", priority: "normal", operationId: crypto.randomUUID() });
    await expect(shopping.buyItem("owner-a", wish.value.id, { actual: "100", accountId: null,
      expectedVersion: wish.value.version, operationId: crypto.randomUUID() })).rejects.toThrow("MOVE_TO_SHOPPING_FIRST");
    const input = { targetListId: destination.value.id, expectedVersion: wish.value.version,
      operationId: crypto.randomUUID() };
    await expect(shopping.moveWishToShopping("owner-b", wish.value.id, input)).rejects.toThrow("ITEM_NOT_FOUND_OR_CONFLICT");
    const moved = await shopping.moveWishToShopping("owner-a", wish.value.id, input);
    expect(moved.value.id).toBe(wish.value.id);
    expect(moved.value.originListId).toBe(wishlist.value.id);
    const replay = await shopping.moveWishToShopping("owner-a", wish.value.id, input);
    expect(replay.replayed).toBe(true);
    expect(await getDb().collection("shoppingItems").countDocuments({ ownerId: "owner-a", title: "Tea" })).toBe(1);
  }, 120000);

  it("reverses a manual expense once while preserving its audit record", async () => {
    const [finance, { getDb }] = await Promise.all([
      import("../../src/modules/finance/service"), import("../../src/core/db/client"),
    ]);
    const date = new Date().toISOString().slice(0, 10);
    const account = await finance.createAccount("owner-a", { name: "Correction wallet", currency: "IRT",
      openingBalance: "1000", operationId: crypto.randomUUID() });
    await finance.saveBudget("owner-a", { category: "Correction food", currency: "IRT",
      periodStart: date, periodEnd: date, limit: "100", operationId: crypto.randomUUID() });
    const expense = await finance.createTransaction("owner-a", { kind: "expense", amount: "25",
      accountId: account.value.id, destinationAccountId: null, category: "Correction food",
      occurredAt: new Date().toISOString(), sourceRef: null, operationId: crypto.randomUUID() });
    const owned = await finance.accountOwned("owner-a", account.value.id);
    expect(await finance.accountBalance("owner-a", owned!)).toBe("975");
    const input = { reason: "Entered in error", expectedVersion: expense.value.version,
      operationId: crypto.randomUUID() };
    await expect(finance.reverseTransaction("owner-b", expense.value.id, input)).rejects.toThrow("TRANSACTION_NOT_FOUND_OR_CONFLICT");
    const reversed = await finance.reverseTransaction("owner-a", expense.value.id, input);
    expect(reversed.value.reversalRef).toBe(expense.value.id);
    expect((await finance.reverseTransaction("owner-a", expense.value.id, input)).replayed).toBe(true);
    expect(await finance.accountBalance("owner-a", owned!)).toBe("1000");
    expect((await finance.budgetReport("owner-a", date, date)).find((item) => item.category === "Correction food")?.spent).toBe("0");
    expect(await getDb().collection("financialTransactions").countDocuments({ ownerId: "owner-a",
      sourceRef: `reversal:${expense.value.id}` })).toBe(1);
  }, 120000);

  it("extends recurring calendar occurrences past the initial horizon once", async () => {
    const [calendar, { getDb }, { dateMinusDays }] = await Promise.all([
      import("../../src/modules/calendar/service"), import("../../src/core/db/client"),
      import("../../src/core/time/local-date"),
    ]);
    const today = new Date().toISOString().slice(0, 10);
    const event = await calendar.createCalendarEvent("owner-a", { title: "Daily series", allDay: true,
      startDate: today, endDate: null, localTime: null, durationMinutes: null, timezone: "UTC",
      recurrence: { calendar: "gregorian", frequency: "daily", interval: 1, weekdays: [],
        monthEndPolicy: "skip", untilDate: null }, operationId: crypto.randomUUID() });
    const seriesId = new ObjectId(event.value.recurrenceId!);
    const before = await getDb().collection("occurrences").countDocuments({ ownerId: "owner-a", seriesId });
    const future = new Date(Date.now() + 100 * 86400000);
    for (let count = 0; count < 30; count++) {
      await calendar.extendOneCalendarSeries(future);
      const current = await getDb().collection<{ materializedThrough?: string }>("recurrenceSeries")
        .findOne({ _id: seriesId, ownerId: "owner-a" });
      if (current?.materializedThrough === dateMinusDays(future.toISOString().slice(0, 10), -90)) break;
    }
    const after = await getDb().collection("occurrences").countDocuments({ ownerId: "owner-a", seriesId });
    expect(after).toBeGreaterThan(before);
    expect(await getDb().collection("occurrences").countDocuments({ ownerId: "owner-a", seriesId,
      date: dateMinusDays(future.toISOString().slice(0, 10), -90) })).toBe(1);
    expect(await getDb().collection("occurrences").countDocuments({ ownerId: "owner-b", seriesId })).toBe(0);
  }, 120000);

  it("purges a deleted account's files and domain data without touching another owner", async () => {
    const [{ getDb }, purge, { storageAdapter }] = await Promise.all([
      import("../../src/core/db/client"), import("../../src/core/account/purge"),
      import("../../src/core/storage/adapter"),
    ]);
    const { Readable } = await import("node:stream");
    const ownerId = `purge-${crypto.randomUUID().replaceAll("-", "")}`;
    const key = crypto.randomUUID().replaceAll("-", "");
    const db = getDb();
    const root = await mkdtemp(join(tmpdir(), "lifeos-purge-"));
    process.env.PRIVATE_STORAGE_DIR = root;
    try {
      await db.collection<{ _id: string; email: string }>("user").insertOne({ _id: ownerId, email: `${ownerId}@example.test` });
      await db.collection("notes").insertOne({ ownerId, title: "Private note" });
      await db.collection("notes").insertOne({ ownerId: "owner-b", title: "Preserved note" });
      await db.collection("shoppingCorrections").insertOne({ ownerId, reason: "Private correction" });
      await db.collection("shoppingCorrections").insertOne({ ownerId: "owner-b", reason: "Preserved correction" });
      await db.collection("tradeCorrections").insertOne({ ownerId, reason: "Private trade correction" });
      await db.collection("paymentCorrections").insertOne({ ownerId, reason: "Private payment correction" });
      await db.collection("modeSchedules").insertOne({ ownerId, modeId: "work", enabled: true });
      await storageAdapter().put(ownerId, key, Readable.from([Buffer.from("file bytes")]), "text/plain");
      await db.collection("fileAssets").insertOne({ ownerId, storageKey: key });
      await purge.enqueueAccountPurge(ownerId);
      expect(await purge.processOneAccountPurge()).toBe(true);
      expect(await db.collection("notes").countDocuments({ ownerId })).toBe(1);
      await db.collection<{ _id: string }>("user").deleteOne({ _id: ownerId });
      await purge.activateAccountPurge(ownerId);
      for (let count = 0; count < 100 && await db.collection("accountPurgeJobs").countDocuments({ ownerId }); count++) {
        await purge.processOneAccountPurge(new Date(Date.now() + 120000));
      }
      expect(await db.collection("accountPurgeJobs").countDocuments({ ownerId })).toBe(0);
      expect(await db.collection("notes").countDocuments({ ownerId })).toBe(0);
      expect(await db.collection("shoppingCorrections").countDocuments({ ownerId })).toBe(0);
      expect(await db.collection("tradeCorrections").countDocuments({ ownerId })).toBe(0);
      expect(await db.collection("paymentCorrections").countDocuments({ ownerId })).toBe(0);
      expect(await db.collection("modeSchedules").countDocuments({ ownerId })).toBe(0);
      expect(await db.collection("shoppingCorrections").countDocuments({ ownerId: "owner-b" })).toBe(1);
      expect(await db.collection("fileAssets").countDocuments({ ownerId })).toBe(0);
      expect(await db.collection("notes").countDocuments({ ownerId: "owner-b", title: "Preserved note" })).toBe(1);
      await expect(storageAdapter().get(ownerId, key).then(async (stream) => {
        for await (const chunk of stream) { if (chunk) break; }
      })).rejects.toThrow();
    } finally {
      delete process.env.PRIVATE_STORAGE_DIR;
      await rm(root, { recursive: true, force: true });
    }
  }, 120000);

  it("exports and restores owned documents, relations and file bytes with new IDs", async () => {
    const [{ getDb }, portability, notes, files, links, shopping, trades, finance,
      { storageAdapter }] = await Promise.all([
      import("../../src/core/db/client"), import("../../src/core/account/portability"),
      import("../../src/modules/notes/service"), import("../../src/modules/files/service"),
      import("../../src/core/relations/service"), import("../../src/modules/shopping/service"),
      import("../../src/modules/trades/service"), import("../../src/modules/finance/service"),
      import("../../src/core/storage/adapter"),
    ]);
    const source = `backup-${crypto.randomUUID().replaceAll("-", "")}`;
    const target = `restore-${crypto.randomUUID().replaceAll("-", "")}`;
    const root = await mkdtemp(join(tmpdir(), "lifeos-backup-"));
    process.env.PRIVATE_STORAGE_DIR = root;
    try {
      const note = await notes.createNote(source, { title: "Restored note", body: "Private body",
        operationId: crypto.randomUUID() });
      const file = await files.uploadFile(source, { filename: "sample.txt", tags: [],
        operationId: crypto.randomUUID() }, Buffer.from("private portable bytes"));
      await links.createLink(source, { source: { type: "note", id: note.value.id },
        target: { type: "file", id: file.value.id }, relationType: "attachment",
        operationId: crypto.randomUUID() });
      const list = await shopping.createList(source, { title: "Portable shopping", currency: "IRT",
        operationId: crypto.randomUUID() });
      const item = await shopping.createItem(source, list.value.id, { title: "Portable rice", quantity: "1",
        unit: "bag", estimate: "100", priority: "normal", operationId: crypto.randomUUID() });
      const bought = await shopping.buyItem(source, item.value.id, { actual: "100", accountId: null,
        expectedVersion: item.value.version, operationId: crypto.randomUUID() });
      await shopping.correctBoughtItem(source, item.value.id, { action: "adjust", actual: "80",
        accountId: null, reason: "Price was wrong", expectedVersion: bought.value.version,
        operationId: crypto.randomUUID() });
      const account = await finance.createAccount(source, { name: "Portable wallet", currency: "IRT",
        openingBalance: "1000", operationId: crypto.randomUUID() });
      const instrument = await trades.createInstrument(source, { symbol: "PORTABLE_AU", name: "Portable gold",
        unit: "gram", currency: "IRT", precision: 3, operationId: crypto.randomUUID() });
      const tradeInput = { instrumentId: instrument.value.id, accountId: account.value.id, side: "buy",
        quantity: "1", executedPrice: "100", referencePrice: null, fee: "0", counterparty: null,
        occurredAt: new Date().toISOString(), settlementDueAt: null, operationId: crypto.randomUUID() };
      const trade = await trades.recordTrade(source, tradeInput);
      await trades.correctTrade(source, trade.value.id, { ...tradeInput, quantity: "2",
        reason: "Quantity was two grams", expectedVersion: trade.value.version,
        operationId: crypto.randomUUID() });
      const obligations = await import("../../src/modules/obligations/service");
      const obligation = await obligations.createObligation(source, { kind: "bill", title: "Portable bill",
        currency: "IRT", amount: "100", counterparty: null, firstDueDate: "2026-12-15",
        frequency: "once", calendar: "gregorian", monthEndPolicy: "last-day", untilDate: null,
        operationId: crypto.randomUUID() });
      const occurrence = (await obligations.obligationsOverview(source)).occurrences
        .find((value) => value.obligationId === obligation.value.id)!;
      await obligations.payOccurrence(source, occurrence.id, { amount: "100", accountId: account.value.id,
        expectedVersion: occurrence.version, operationId: crypto.randomUUID() });
      const payment = (await obligations.obligationsOverview(source)).payments[0];
      await obligations.correctPayment(source, payment.id, { action: "adjust", amount: "80",
        accountId: account.value.id, reason: "Correct portable amount", expectedVersion: payment.version,
        operationId: crypto.randomUUID() });
      const modes = await import("../../src/modules/modes/service");
      await modes.createModeSchedule(source, { modeId: "work", localTime: "09:30", weekdays: [1, 3],
        operationId: crypto.randomUUID() });
      const library = await import("../../src/modules/library/service");
      const pdf = await files.uploadFile(source, { filename: "portable.pdf",
        operationId: crypto.randomUUID() }, Buffer.from("%PDF-1.4\nportable book\n"));
      const book = await library.createBook(source, { fileId: pdf.value.id, title: "Portable book",
        category: "Study", goalId: null, operationId: crypto.randomUUID() });
      await library.updateDisplay(source, book.value.id, { currentPage: 1, pageCount: 5,
        layout: "paged", zoom: 1, expectedVersion: book.value.version, operationId: crypto.randomUUID() });
      await library.readingSession(source, book.value.id, { action: "start", operationId: crypto.randomUUID() });
      await library.readingSession(source, book.value.id, { action: "finish", endPage: 3,
        operationId: crypto.randomUUID() });
      const finished = (await library.listReadingSessions(source, book.value.id)).items[0];
      await library.correctReadingSession(source, book.value.id, finished.id, { endPage: 2,
        reason: "Portable correction", expectedVersion: finished.version, operationId: crypto.randomUUID() });
      const weather = await import("../../src/modules/weather/service");
      const city = await weather.saveLocation(source, { name: "Portable Shiraz", country: "Iran",
        countryCode: "IR", latitude: 29.5918, longitude: 52.5837, timezone: "Asia/Tehran",
        operationId: crypto.randomUUID() });
      await weather.setDefaultWeatherLocation(source, { locationId: city.value.id,
        operationId: crypto.randomUUID() });
      const raw = await portability.exportBackup(source);
      expect(raw).not.toContain('"password"');
      const preview = await portability.previewBackup(target, raw);
      expect(preview).toMatchObject({ canRestore: true, fileCount: 2 });
      const restored = await portability.restoreBackup(target, raw);
      expect(restored.restored).toBe(true);
      const db = getDb();
      const targetNote = await db.collection<{ _id: ObjectId; ownerId: string }>("notes")
        .findOne({ ownerId: target });
      const targetFile = await files.fileCollection().findOne({ ownerId: target, filename: "sample.txt" });
      expect(targetNote?._id.toHexString()).not.toBe(note.value.id);
      expect(targetFile?._id.toHexString()).not.toBe(file.value.id);
      expect(await db.collection("entityLinks").findOne({ ownerId: target,
        sourceId: targetFile?._id, targetId: targetNote?._id })).toBeTruthy();
      expect(await db.collection("entityLinks").countDocuments({ ownerId: source })).toBe(1);
      const targetShopping = await db.collection("shoppingItems").findOne({ ownerId: target, title: "Portable rice" });
      expect(await db.collection("shoppingCorrections").findOne({ ownerId: target,
        itemId: targetShopping?._id, reason: "Price was wrong" })).toBeTruthy();
      const targetTrade = await db.collection("trades").findOne({ ownerId: target });
      expect(await db.collection("tradeCorrections").findOne({ ownerId: target,
        tradeId: targetTrade?._id, reason: "Quantity was two grams" })).toBeTruthy();
      const targetPayment = await db.collection("payments").findOne({ ownerId: target });
      expect(await db.collection("paymentCorrections").findOne({ ownerId: target,
        paymentId: targetPayment?._id, reason: "Correct portable amount" })).toBeTruthy();
      expect(await db.collection("modeSchedules").findOne({ ownerId: target,
        modeId: "work", localTime: "09:30" })).toBeTruthy();
      const targetCity = (await weather.savedLocations(target)).find((item) => item.name === "Portable Shiraz")!;
      expect(targetCity.id).not.toBe(city.value.id);
      expect(await weather.defaultWeatherLocationId(target)).toBe(targetCity.id);
      const targetBook = await db.collection<{ _id: ObjectId }>("books")
        .findOne({ ownerId: target, title: "Portable book" });
      const targetSession = await db.collection<{ _id: ObjectId }>("readingSessions")
        .findOne({ ownerId: target, bookId: targetBook?._id });
      expect(targetSession).toMatchObject({ endPage: 2 });
      expect(await db.collection("readingSessionCorrections").findOne({ ownerId: target,
        bookId: targetBook?._id, sessionId: targetSession?._id })).toMatchObject({
          fromPage: 3, toPage: 2, reason: "Portable correction" });
      const stream = await storageAdapter().get(target, targetFile!.storageKey);
      const chunks: Buffer[] = [];
      for await (const chunk of stream) chunks.push(Buffer.from(chunk));
      expect(Buffer.concat(chunks).toString()).toBe("private portable bytes");
      const legacy = BSON.EJSON.parse(raw, { relaxed: true }) as { collections: Record<string, unknown> };
      delete legacy.collections.shoppingCorrections;
      delete legacy.collections.tradeCorrections;
      delete legacy.collections.paymentCorrections;
      delete legacy.collections.modeSchedules;
      delete legacy.collections.weatherPreferences;
      delete legacy.collections.readingSessionCorrections;
      const legacyTarget = `restore-legacy-${crypto.randomUUID().replaceAll("-", "")}`;
      const legacyRaw = BSON.EJSON.stringify(legacy, { relaxed: true });
      expect((await portability.previewBackup(legacyTarget, legacyRaw)).counts.shoppingCorrections).toBe(0);
      expect((await portability.previewBackup(legacyTarget, legacyRaw)).counts.tradeCorrections).toBe(0);
      expect((await portability.previewBackup(legacyTarget, legacyRaw)).counts.paymentCorrections).toBe(0);
      expect((await portability.previewBackup(legacyTarget, legacyRaw)).counts.modeSchedules).toBe(0);
      expect((await portability.previewBackup(legacyTarget, legacyRaw)).counts.weatherPreferences).toBe(0);
      expect((await portability.previewBackup(legacyTarget, legacyRaw)).counts.readingSessionCorrections).toBe(0);
      expect((await portability.restoreBackup(legacyTarget, legacyRaw)).restored).toBe(true);
      expect(await weather.defaultWeatherLocationId(legacyTarget)).toBe("tehran");
      await expect(portability.restoreBackup(target, raw)).rejects.toThrow("RESTORE_REQUIRES_EMPTY_ACCOUNT");
    } finally {
      delete process.env.PRIVATE_STORAGE_DIR;
      await rm(root, { recursive: true, force: true });
    }
  }, 120000);
});
