import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { occurrenceUpdateSchema, updateOccurrence } from "@/src/modules/calendar/service";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, occurrenceUpdateSchema);
  if (input instanceof Response) return input;
  try { return privateJson((await updateOccurrence(ownerId, (await params).id, input)).value); }
  catch { return apiError("OCCURRENCE_NOT_FOUND_OR_CONFLICT", 409); }
}
