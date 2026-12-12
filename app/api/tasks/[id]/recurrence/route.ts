import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { editTaskRecurrence, editTaskRecurrenceSchema } from "@/src/modules/tasks/service";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, editTaskRecurrenceSchema);
  if (input instanceof Response) return input;
  try {
    const result = await editTaskRecurrence(ownerId, (await params).id, input);
    return privateJson(result.value);
  } catch (error) {
    const code = error instanceof Error ? error.message : "SERIES_UPDATE_FAILED";
    return apiError(code, code === "TASK_NOT_FOUND" ? 404 : 409);
  }
}
