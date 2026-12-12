import { Decimal128, ObjectId, type ClientSession } from "mongodb";
import { z } from "zod";
import { getDb } from "@/src/core/db/client";
import { withMutationReceipt } from "@/src/core/db/mutation";
import { normalizeSearch } from "@/src/core/search/normalize";
import { goalCollection, taskCollection, taskDto, type TaskDocument } from "@/src/modules/goals/repository";
import { emitAutomationEvent } from "@/src/modules/automations/service";
import { dateMinusDays, validDateOnly } from "@/src/core/time/local-date";
import { occurrencesBetween, type RecurrenceRule } from "@/src/core/time/recurrence";

const id = z.string().regex(/^[0-9a-f]{24}$/i);
const optId = id.nullable().optional();
const dateOnly = z.string().refine(validDateOnly).nullable().optional();
const checklist = z.array(z.object({ id: z.uuid(), title: z.string().trim().min(1).max(120), done: z.boolean() })).max(100);
const recurrence = z.object({ calendar: z.enum(["gregorian", "persian"]),
  frequency: z.enum(["daily", "weekly", "monthly", "yearly"]), interval: z.int().min(1).max(12),
  weekdays: z.array(z.int().min(0).max(6)).max(7).default([]),
  monthEndPolicy: z.enum(["skip", "last-day"]).default("skip"),
  untilDate: z.string().refine(validDateOnly).nullable().default(null) });
type TaskRecurrence = RecurrenceRule & { _id: ObjectId; ownerId: string; active: boolean;
  createdAt: Date; updatedAt: Date; version: number; schemaVersion: number };
const recurrenceCollection = () => getDb().collection<TaskRecurrence>("taskRecurrences");
const recurrenceDto = (item: TaskRecurrence) => ({ id: item._id.toHexString(), active: item.active,
  startDate: item.startDate, calendar: item.calendar, frequency: item.frequency,
  interval: item.interval, weekdays: item.weekdays, monthEndPolicy: item.monthEndPolicy,
  untilDate: item.untilDate, version: item.version });
export async function taskRecurrenceFor(ownerId: string, recurrenceId: string | null) {
  if (!recurrenceId || !id.safeParse(recurrenceId).success) return null;
  const item = await recurrenceCollection().findOne({ _id: new ObjectId(recurrenceId), ownerId });
  return item ? recurrenceDto(item) : null;
}
export const editTaskRecurrenceSchema = recurrence.extend({
  startDate: z.string().refine(validDateOnly), expectedTaskVersion: z.int().positive(),
  expectedRecurrenceVersion: z.int().positive(), operationId: z.uuid(),
}).refine((value) => !value.untilDate || value.untilDate >= value.startDate, "INVALID_SERIES_END");

export const createTaskSchema = z.object({
  title: z.string().trim().min(2).max(120), goalId: optId, projectId: optId, parentId: optId,
  dueDate: dateOnly, dueAt: z.iso.datetime().nullable().optional(),
  priority: z.enum(["normal", "high"]).default("normal"), checklist: checklist.default([]), operationId: z.uuid(),
  recurrence: recurrence.nullable().default(null),
});
export const updateTaskSchema = createTaskSchema.omit({ operationId: true }).partial().extend({
  status: z.enum(["open", "done"]).optional(), archived: z.boolean().optional(),
  stopRecurrence: z.boolean().optional(),
  expectedVersion: z.int().positive(), operationId: z.uuid().optional(),
});

async function validateReferences(ownerId: string, values: { goalId?: string | null; projectId?: string | null; parentId?: string | null }, session: ClientSession, selfId?: ObjectId) {
  if (values.goalId) {
    const goal = await goalCollection(getDb()).findOne({ _id: new ObjectId(values.goalId), ownerId, deletedAt: { $exists: false } }, { session });
    if (!goal) throw new Error("GOAL_NOT_FOUND");
  }
  if (values.projectId) {
    const project = await getDb().collection("projects").findOne({ _id: new ObjectId(values.projectId), ownerId, deletedAt: { $exists: false } }, { session });
    if (!project) throw new Error("PROJECT_NOT_FOUND");
  }
  if (values.parentId) {
    let parentId: ObjectId | null = new ObjectId(values.parentId);
    for (let depth = 0; parentId && depth < 8; depth++) {
      if (selfId?.equals(parentId)) throw new Error("TASK_CYCLE");
      const parent: TaskDocument | null = await taskCollection(getDb()).findOne({ _id: parentId, ownerId, deletedAt: { $exists: false } }, { session });
      if (!parent) throw new Error("PARENT_NOT_FOUND");
      parentId = parent.parentId;
      if (depth === 7 && parentId) throw new Error("TASK_DEPTH_EXCEEDED");
    }
  }
}

async function syncTaskProgress(ownerId: string, task: TaskDocument, session: ClientSession) {
  const sourceRef = `task:${task._id.toHexString()}`;
  const collection = getDb().collection("goalProgress");
  const previous = await collection.findOne({ ownerId, sourceRef }, { session });
  if (!task.goalId && !previous) return;
  const now = new Date();
  const goalId = task.goalId ?? previous?.goalId;
  if (!goalId) return;
  await collection.updateOne({ ownerId, sourceRef }, {
    $set: { goalId, delta: Decimal128.fromString(task.goalId && task.status === "done" && !task.deletedAt ? "1" : "0"),
      occurredAt: now, updatedAt: now },
    $setOnInsert: { _id: new ObjectId(), ownerId, sourceRef, createdAt: now, schemaVersion: 1 },
    $inc: { version: 1 },
  }, { upsert: true, session });
}

export async function createTask(ownerId: string, raw: unknown) {
  const input = createTaskSchema.parse(raw);
  return withMutationReceipt(ownerId, input.operationId, "task.create", async (session) => {
    await validateReferences(ownerId, input, session);
    if (input.recurrence && !input.dueDate) throw new Error("RECURRENCE_NEEDS_DUE_DATE");
    const now = new Date();
    const recurrenceId = input.recurrence ? new ObjectId() : null;
    const task: TaskDocument = { _id: new ObjectId(), ownerId, goalId: input.goalId ? new ObjectId(input.goalId) : null,
      projectId: input.projectId ? new ObjectId(input.projectId) : null, parentId: input.parentId ? new ObjectId(input.parentId) : null,
      recurrenceId, title: input.title, titleNormalized: normalizeSearch(input.title), status: "open", priority: input.priority,
      dueAt: input.dueAt ? new Date(input.dueAt) : null, dueDate: input.dueDate ?? null, checklist: input.checklist,
      createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 };
    await taskCollection(getDb()).insertOne(task, { session });
    if (recurrenceId && input.recurrence) await recurrenceCollection().insertOne({ _id: recurrenceId, ownerId,
      active: true, startDate: input.dueDate!, ...input.recurrence,
      createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 }, { session });
    return taskDto(task);
  });
}

export async function updateTask(ownerId: string, idString: string, raw: unknown) {
  const input = updateTaskSchema.parse(raw);
  if (!ObjectId.isValid(idString)) throw new Error("TASK_NOT_FOUND");
  const operationId = input.operationId ?? crypto.randomUUID();
  return withMutationReceipt(ownerId, operationId, "task.update", async (session) => {
    const _id = new ObjectId(idString);
    const current = await taskCollection(getDb()).findOne({ _id, ownerId, deletedAt: { $exists: false } }, { session });
    if (!current) throw new Error("TASK_NOT_FOUND");
    if (current.version !== input.expectedVersion) throw new Error("VERSION_CONFLICT");
    if (current.planSourceRef &&
      (input.dueDate !== undefined && input.dueDate !== current.dueDate ||
        input.goalId !== undefined && input.goalId !== current.goalId?.toHexString()))
      throw new Error("PLAN_STEP_EDIT_REQUIRES_PLAN");
    await validateReferences(ownerId, input, session, _id);
    if (input.dueDate !== undefined && input.dueDate !== current.dueDate && current.recurrenceId &&
      await recurrenceCollection().findOne({ _id: current.recurrenceId, ownerId, active: true }, { session }))
      throw new Error("RECURRENCE_EDIT_REQUIRES_SERIES");
    const now = new Date();
    const changes: Partial<TaskDocument> = { updatedAt: now };
    if (input.title !== undefined) { changes.title = input.title; changes.titleNormalized = normalizeSearch(input.title); }
    if (input.status !== undefined) changes.status = input.status;
    if (input.priority !== undefined) changes.priority = input.priority;
    if (input.goalId !== undefined) changes.goalId = input.goalId ? new ObjectId(input.goalId) : null;
    if (input.projectId !== undefined) changes.projectId = input.projectId ? new ObjectId(input.projectId) : null;
    if (input.parentId !== undefined) changes.parentId = input.parentId ? new ObjectId(input.parentId) : null;
    if (input.dueDate !== undefined) changes.dueDate = input.dueDate;
    if (input.dueAt !== undefined) changes.dueAt = input.dueAt ? new Date(input.dueAt) : null;
    if (input.checklist !== undefined) changes.checklist = input.checklist;
    if (input.recurrence) throw new Error("RECURRENCE_EDIT_REQUIRES_NEW_SERIES");
    if (input.archived === true) changes.archivedAt = now;
    const task = await taskCollection(getDb()).findOneAndUpdate({ _id, ownerId, version: current.version },
      { $set: changes, $inc: { version: 1 }, ...(input.archived === false ? { $unset: { archivedAt: "" } } : {}) },
      { session, returnDocument: "after" });
    if (!task) throw new Error("VERSION_CONFLICT");
    await syncTaskProgress(ownerId, task, session);
    if (input.stopRecurrence && task.recurrenceId) {
      await recurrenceCollection().updateOne({ _id: task.recurrenceId, ownerId, active: true },
        { $set: { active: false, updatedAt: now }, $inc: { version: 1 } }, { session });
    }
    if (current.status !== "done" && task.status === "done" && task.recurrenceId && task.dueDate && !input.stopRecurrence) {
      const rule = await recurrenceCollection().findOne({ _id: task.recurrenceId, ownerId, active: true }, { session });
      if (rule) {
        const from = dateMinusDays(task.dueDate, -1);
        let nextDate: string | null = null;
        for (let windowStart = from, iteration = 0; iteration < 4 && !nextDate; iteration++) {
          const through = dateMinusDays(windowStart, -179);
          nextDate = occurrencesBetween(rule, windowStart, through)[0] ?? null;
          windowStart = dateMinusDays(through, -1);
        }
        if (nextDate) {
          const next: TaskDocument = { _id: new ObjectId(), ownerId, goalId: task.goalId,
            projectId: task.projectId, parentId: null, recurrenceId: task.recurrenceId,
            title: task.title, titleNormalized: task.titleNormalized, status: "open", priority: task.priority,
            dueAt: null, dueDate: nextDate, checklist: task.checklist.map((item) => ({ ...item, done: false })),
            createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 };
          await taskCollection(getDb()).updateOne({ ownerId, recurrenceId: task.recurrenceId, dueDate: nextDate },
            { $setOnInsert: next }, { upsert: true, session });
        }
      }
    }
    if (current.status !== "done" && task.status === "done")
      await emitAutomationEvent(ownerId, "task.done", `task:${task._id.toHexString()}`,
        task.version, task._id, {}, new Date(), session);
    return taskDto(task);
  });
}

/** Change the upcoming occurrence and the rule without rewriting completed history. */
export async function editTaskRecurrence(ownerId: string, taskId: string, raw: unknown) {
  const input = editTaskRecurrenceSchema.parse(raw);
  if (!id.safeParse(taskId).success) throw new Error("TASK_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "task.recurrence.edit", async (session) => {
    const now = new Date();
    const task = await taskCollection(getDb()).findOne({ _id: new ObjectId(taskId), ownerId,
      deletedAt: { $exists: false }, version: input.expectedTaskVersion }, { session });
    if (!task) throw new Error("TASK_NOT_FOUND_OR_CONFLICT");
    if (!task.recurrenceId || task.status !== "open" || task.archivedAt)
      throw new Error("SERIES_TASK_NOT_OPEN");
    const rule = await recurrenceCollection().findOne({ _id: task.recurrenceId, ownerId,
      active: true, version: input.expectedRecurrenceVersion }, { session });
    if (!rule) throw new Error("RECURRENCE_NOT_FOUND_OR_CONFLICT");
    const nextRule: RecurrenceRule = { startDate: input.startDate, calendar: input.calendar,
      frequency: input.frequency, interval: input.interval, weekdays: input.weekdays,
      monthEndPolicy: input.monthEndPolicy, untilDate: input.untilDate };
    if (!occurrencesBetween(nextRule, input.startDate, input.startDate).length)
      throw new Error("INVALID_SERIES_START");
    const otherOpen = await taskCollection(getDb()).findOne({ ownerId, recurrenceId: rule._id,
      _id: { $ne: task._id }, status: "open", deletedAt: { $exists: false } }, { session });
    if (otherOpen) throw new Error("SERIES_HAS_OTHER_OPEN_TASK");
    if (await taskCollection(getDb()).findOne({ ownerId, recurrenceId: rule._id,
      _id: { $ne: task._id }, dueDate: input.startDate }, { session }))
      throw new Error("SERIES_DATE_CONFLICT");
    const latestDone = await taskCollection(getDb()).find({ ownerId, recurrenceId: rule._id,
      status: "done", dueDate: { $type: "string" }, deletedAt: { $exists: false } }, { session })
      .sort({ dueDate: -1 }).limit(1).next();
    if (latestDone?.dueDate && input.startDate <= latestDone.dueDate)
      throw new Error("SERIES_ORDER_CONFLICT");
    const updatedRule = await recurrenceCollection().findOneAndUpdate({ _id: rule._id, ownerId,
      active: true, version: rule.version }, { $set: { ...nextRule, updatedAt: now },
      $inc: { version: 1 } }, { session, returnDocument: "after" });
    if (!updatedRule) throw new Error("RECURRENCE_NOT_FOUND_OR_CONFLICT");
    const updatedTask = await taskCollection(getDb()).findOneAndUpdate({ _id: task._id, ownerId,
      version: task.version, status: "open", deletedAt: { $exists: false } },
    { $set: { dueDate: input.startDate, dueAt: null, updatedAt: now }, $inc: { version: 1 } },
    { session, returnDocument: "after" });
    if (!updatedTask) throw new Error("TASK_NOT_FOUND_OR_CONFLICT");
    return { task: taskDto(updatedTask), recurrence: recurrenceDto(updatedRule) };
  });
}

export async function deleteTask(ownerId: string, idString: string, expectedVersion: number, operationId: string) {
  if (!ObjectId.isValid(idString)) throw new Error("TASK_NOT_FOUND");
  return withMutationReceipt(ownerId, operationId, "task.delete", async (session) => {
    const now = new Date();
    const task = await taskCollection(getDb()).findOneAndUpdate({ _id: new ObjectId(idString), ownerId,
      version: expectedVersion, deletedAt: { $exists: false } }, { $set: { deletedAt: now, updatedAt: now }, $inc: { version: 1 } }, { session, returnDocument: "after" });
    if (!task) throw new Error("VERSION_CONFLICT");
    await syncTaskProgress(ownerId, task, session);
    await taskCollection(getDb()).updateMany({ ownerId, parentId: task._id,
      deletedAt: { $exists: false } }, { $set: { parentId: null, updatedAt: now },
      $inc: { version: 1 } }, { session });
    await getDb().collection("entityLinks").updateMany({ ownerId, deletedAt: { $exists: false },
      $or: [{ sourceType: "task", sourceId: task._id }, { targetType: "task", targetId: task._id }] },
    { $set: { deletedAt: now, updatedAt: now }, $inc: { version: 1 } }, { session });
    return { deleted: true, id: idString };
  });
}
