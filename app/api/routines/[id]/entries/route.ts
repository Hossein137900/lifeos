import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { routineStepSchema, updateRoutineStep } from "@/src/modules/habits/routines";

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, routineStepSchema);
  if (input instanceof Response) return input;
  try { return privateJson((await updateRoutineStep(ownerId, (await params).id, input)).value); }
  catch (error) { return apiError(error instanceof Error && error.message === "DAY_NOT_ACTIVE" ? "DAY_NOT_ACTIVE" : "ROUTINE_NOT_FOUND_OR_CONFLICT",
    error instanceof Error && error.message === "DAY_NOT_ACTIVE" ? 400 : 409); }
}
