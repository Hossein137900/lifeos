import { Db, ObjectId, type ClientSession } from "mongodb";
import { normalizeSearch } from "@/src/core/search/normalize";

export type GoalDocument = {
  _id: ObjectId;
  ownerId: string;
  title: string;
  titleNormalized: string;
  description: string;
  target: string | null;
  unit: string | null;
  plan: string;
  startDate?: string | null;
  endDate?: string | null;
  archivedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
  version: number;
  schemaVersion: number;
  deletedAt?: Date;
};

export type TaskDocument = {
  _id: ObjectId;
  ownerId: string;
  goalId: ObjectId | null;
  title: string;
  titleNormalized: string;
  status: "open" | "done";
  priority: "normal" | "high";
  dueAt: Date | null;
  dueDate: string | null;
  projectId: ObjectId | null;
  parentId: ObjectId | null;
  recurrenceId: ObjectId | null;
  checklist: { id: string; title: string; done: boolean }[];
  noteSourceRef?: string;
  planSourceRef?: string;
  createdAt: Date;
  updatedAt: Date;
  version: number;
  schemaVersion: number;
  archivedAt?: Date;
  deletedAt?: Date;
};

export function goalCollection(db: Db) {
  return db.collection<GoalDocument>("goals");
}

export function taskCollection(db: Db) {
  return db.collection<TaskDocument>("tasks");
}

export async function insertGoalAndTask(
  db: Db,
  ownerId: string,
  title: string,
  description: string,
  taskTitle: string,
  session: ClientSession,
  now: Date,
) {
  const goal: GoalDocument = {
    _id: new ObjectId(), ownerId, title, titleNormalized: normalizeSearch(title),
    description, target: null, unit: null, plan: "", createdAt: now, updatedAt: now,
    version: 1, schemaVersion: 1,
  };
  const task: TaskDocument = {
    _id: new ObjectId(), ownerId, goalId: goal._id, title: taskTitle,
    titleNormalized: normalizeSearch(taskTitle), status: "open", priority: "normal",
    dueAt: null, dueDate: null, projectId: null, parentId: null, recurrenceId: null,
    checklist: [], createdAt: now, updatedAt: now, version: 1, schemaVersion: 1,
  };
  await goalCollection(db).insertOne(goal, { session });
  await taskCollection(db).insertOne(task, { session });
  return { goal, task };
}

export async function listGoals(db: Db, ownerId: string, limit = 20) {
  const size = Math.max(1, Math.min(50, limit));
  return goalCollection(db).find({ ownerId, deletedAt: { $exists: false } })
    .sort({ updatedAt: -1, _id: -1 }).limit(size).toArray();
}

export async function listOpenTasks(db: Db, ownerId: string, limit = 30) {
  const size = Math.max(1, Math.min(50, limit));
  return taskCollection(db).find({ ownerId, status: "open", deletedAt: { $exists: false } })
    .sort({ dueAt: 1, _id: -1 }).limit(size).toArray();
}

export function goalDto(goal: GoalDocument) {
  return { id: goal._id.toHexString(), title: goal.title, description: goal.description,
    target: goal.target, unit: goal.unit, plan: goal.plan, startDate: goal.startDate ?? null, endDate: goal.endDate ?? null,
    archivedAt: goal.archivedAt?.toISOString() ?? null,
    createdAt: goal.createdAt.toISOString(), updatedAt: goal.updatedAt.toISOString(), version: goal.version };
}

export function taskDto(task: TaskDocument) {
  return { id: task._id.toHexString(), goalId: task.goalId?.toHexString() ?? null, title: task.title,
    status: task.status, priority: task.priority, dueAt: task.dueAt?.toISOString() ?? null, dueDate: task.dueDate,
    projectId: task.projectId?.toHexString() ?? null, parentId: task.parentId?.toHexString() ?? null,
    recurrenceId: task.recurrenceId?.toHexString() ?? null,
    isPlanStep: Boolean(task.planSourceRef),
    checklist: task.checklist, archivedAt: task.archivedAt?.toISOString() ?? null,
    createdAt: task.createdAt.toISOString(), updatedAt: task.updatedAt.toISOString(), version: task.version };
}
