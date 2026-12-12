import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/src/core/db/client";
import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { goalCollection, goalDto } from "@/src/modules/goals/repository";
import { deleteGoal, goalProgress, goalUpdateSchema, updateGoal } from "@/src/modules/goals/manage";

type Context = { params: Promise<{ id: string }> };
export async function GET(request: Request, { params }: Context) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const { id } = await params;
  if (!ObjectId.isValid(id)) return apiError("NOT_FOUND", 404);
  const goal = await goalCollection(getDb()).findOne({ _id: new ObjectId(id), ownerId, deletedAt: { $exists: false } });
  if (!goal) return apiError("NOT_FOUND", 404);
  return privateJson({ ...goalDto(goal), progress: await goalProgress(ownerId, id) });
}
export async function PATCH(request: Request, { params }: Context) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, goalUpdateSchema);
  if (input instanceof Response) return input;
  try { return privateJson((await updateGoal(ownerId, (await params).id, input)).value); }
  catch (error) {
    if (error instanceof Error && ["INVALID_TARGET", "DATE_ORDER"].includes(error.message)) return apiError(error.message, 400);
    if (error instanceof Error && error.message === "GOAL_NOT_FOUND_OR_CONFLICT") return apiError("NOT_FOUND_OR_CONFLICT", 409);
    return apiError("GOAL_UPDATE_FAILED", 503);
  }
}
export async function DELETE(request: Request, { params }: Context) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, z.object({ expectedVersion: z.int().positive(), operationId: z.uuid() }));
  if (input instanceof Response) return input;
  try { return privateJson((await deleteGoal(ownerId, (await params).id, input.expectedVersion, input.operationId)).value); }
  catch (error) {
    if (error instanceof Error && error.message === "GOAL_HAS_TASKS") return apiError("GOAL_HAS_TASKS", 409);
    return apiError("NOT_FOUND_OR_CONFLICT", 409);
  }
}
