import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/src/core/db/client";
import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { taskCollection, taskDto } from "@/src/modules/goals/repository";
import { updateTask, updateTaskSchema, deleteTask } from "@/src/modules/tasks/service";

type Context = { params: Promise<{ id: string }> };
export async function GET(request: Request, { params }: Context) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const { id } = await params;
  if (!ObjectId.isValid(id)) return apiError("NOT_FOUND", 404);
  const task = await taskCollection(getDb()).findOne({ _id: new ObjectId(id), ownerId, deletedAt: { $exists: false } });
  return task ? privateJson(taskDto(task)) : apiError("NOT_FOUND", 404);
}

export async function PATCH(request: Request, { params }: Context) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, updateTaskSchema);
  if (input instanceof Response) return input;
  try {
    const result = await updateTask(ownerId, (await params).id, input);
    return privateJson(result.value);
  } catch (error) {
    if (error instanceof Error && error.message === "TASK_NOT_FOUND") return apiError("NOT_FOUND", 404);
    if (error instanceof Error && error.message === "VERSION_CONFLICT") return apiError("VERSION_CONFLICT", 409);
    if (error instanceof Error && ["RECURRENCE_EDIT_REQUIRES_SERIES",
      "RECURRENCE_EDIT_REQUIRES_NEW_SERIES", "PLAN_STEP_EDIT_REQUIRES_PLAN"].includes(error.message)) return apiError(error.message, 409);
    if (error instanceof Error && ["GOAL_NOT_FOUND", "PROJECT_NOT_FOUND", "PARENT_NOT_FOUND", "TASK_CYCLE", "TASK_DEPTH_EXCEEDED"].includes(error.message)) return apiError(error.message, 400);
    return apiError("TASK_UPDATE_FAILED", 503);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, z.object({ expectedVersion: z.int().positive(), operationId: z.uuid() }));
  if (input instanceof Response) return input;
  try { return privateJson((await deleteTask(ownerId, (await params).id, input.expectedVersion, input.operationId)).value); }
  catch (error) {
    if (error instanceof Error && error.message === "TASK_NOT_FOUND") return apiError("NOT_FOUND", 404);
    if (error instanceof Error && error.message === "VERSION_CONFLICT") return apiError("VERSION_CONFLICT", 409);
    return apiError("TASK_DELETE_FAILED", 503);
  }
}
