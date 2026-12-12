import { ObjectId, type Filter } from "mongodb";
import { getDb } from "@/src/core/db/client";
import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { taskCollection, taskDto, type TaskDocument } from "@/src/modules/goals/repository";
import { createTask, createTaskSchema } from "@/src/modules/tasks/service";
import { getPreferences } from "@/src/design/preferences";
import { localDate } from "@/src/core/time/local-date";

export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const url = new URL(request.url);
  const status = url.searchParams.get("status");
  if (status && !["all", "open", "done"].includes(status)) return apiError("INVALID_FILTER", 400);
  const due = url.searchParams.get("due") || "all";
  if (!["all", "today", "upcoming", "overdue"].includes(due)) return apiError("INVALID_FILTER", 400);
  const projectId = url.searchParams.get("projectId");
  if (projectId && !/^[0-9a-f]{24}$/i.test(projectId)) return apiError("INVALID_FILTER", 400);
  const parentId = url.searchParams.get("parentId");
  if (parentId && !/^[0-9a-f]{24}$/i.test(parentId)) return apiError("INVALID_FILTER", 400);
  const goalId = url.searchParams.get("goalId");
  if (goalId && !/^[0-9a-f]{24}$/i.test(goalId)) return apiError("INVALID_FILTER", 400);
  const limit = Math.min(50, Math.max(1, Number(url.searchParams.get("limit")) || 30));
  const cursor = url.searchParams.get("cursor");
  let before: { at: Date; id: ObjectId } | undefined;
  if (cursor) {
    try {
      const value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
      if (!ObjectId.isValid(value.id) || !Number.isFinite(Date.parse(value.at))) throw new Error();
      before = { at: new Date(value.at), id: new ObjectId(value.id) };
    } catch { return apiError("INVALID_CURSOR", 400); }
  }
  const query: Filter<TaskDocument> = { ownerId, deletedAt: { $exists: false }, archivedAt: { $exists: false } };
  if (status === "open" || status === "done") query.status = status;
  if (projectId) query.projectId = new ObjectId(projectId);
  if (parentId) query.parentId = new ObjectId(parentId);
  if (goalId) query.goalId = new ObjectId(goalId);
  if (due !== "all") {
    const today = localDate(new Date(), (await getPreferences(ownerId)).timezone);
    query.dueDate = due === "today" ? today : due === "upcoming" ? { $gt: today } : { $lt: today, $ne: null };
  }
  if (before) query.$or = [{ updatedAt: { $lt: before.at } }, { updatedAt: before.at, _id: { $lt: before.id } }];
  const tasks = await taskCollection(getDb()).find(query).sort({ updatedAt: -1, _id: -1 }).limit(limit + 1).toArray();
  const page = tasks.slice(0, limit);
  const last = page.at(-1);
  const nextCursor = tasks.length > limit && last ? Buffer.from(JSON.stringify({ at: last.updatedAt.toISOString(), id: last._id.toHexString() })).toString("base64url") : null;
  return privateJson({ items: page.map(taskDto), nextCursor });
}

export async function POST(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, createTaskSchema);
  if (input instanceof Response) return input;
  try {
    const result = await createTask(ownerId, input);
    return privateJson(result.value, { status: result.replayed ? 200 : 201 });
  } catch (error) {
    if (error instanceof Error && error.message.endsWith("_NOT_FOUND")) return apiError(error.message, 404);
    return apiError("TASK_CREATE_FAILED", 503);
  }
}
