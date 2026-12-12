import { ObjectId } from "mongodb";
import { z } from "zod";
import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { getPreferences } from "@/src/design/preferences";
import { localDate } from "@/src/core/time/local-date";
import { habitCollection, habitSummary, updateHabit, updateHabitSchema, deleteHabit } from "@/src/modules/habits/service";

type Context = { params: Promise<{ id: string }> };
export async function GET(request: Request, { params }: Context) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const { id } = await params;
  if (!ObjectId.isValid(id)) return apiError("NOT_FOUND", 404);
  const item = await habitCollection().findOne({ _id: new ObjectId(id), ownerId, deletedAt: { $exists: false } });
  if (!item) return apiError("NOT_FOUND", 404);
  const today = localDate(new Date(), (await getPreferences(ownerId)).timezone);
  return privateJson(await habitSummary(ownerId, item, today));
}
export async function PATCH(request: Request, { params }: Context) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, updateHabitSchema);
  if (input instanceof Response) return input;
  try { return privateJson((await updateHabit(ownerId, (await params).id, input)).value); }
  catch (error) {
    if (error instanceof Error && error.message === "GOAL_NOT_FOUND") return apiError("GOAL_NOT_FOUND", 400);
    return apiError("NOT_FOUND_OR_CONFLICT", 409);
  }
}
export async function DELETE(request: Request, { params }: Context) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, z.object({ expectedVersion: z.int().positive(), operationId: z.uuid() }));
  if (input instanceof Response) return input;
  try { return privateJson((await deleteHabit(ownerId, (await params).id, input.expectedVersion, input.operationId)).value); }
  catch { return apiError("NOT_FOUND_OR_CONFLICT", 409); }
}
