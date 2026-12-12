import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { deleteRoutine, routineDeleteSchema, editRoutine, editRoutineSchema } from "@/src/modules/habits/routines";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, editRoutineSchema);
  if (input instanceof Response) return input;
  try { return privateJson((await editRoutine(ownerId, (await params).id, input)).value); }
  catch { return apiError("ROUTINE_NOT_FOUND_OR_CONFLICT", 409); }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, routineDeleteSchema);
  if (input instanceof Response) return input;
  try { return privateJson((await deleteRoutine(ownerId, (await params).id, input)).value); }
  catch { return apiError("ROUTINE_NOT_FOUND_OR_CONFLICT", 409); }
}
