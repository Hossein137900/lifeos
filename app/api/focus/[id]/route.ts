import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { focusAction, focusActionSchema } from "@/src/modules/focus/service";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, focusActionSchema);
  if (input instanceof Response) return input;
  try { return privateJson((await focusAction(ownerId, (await params).id, input)).value); }
  catch (error) {
    if (error instanceof Error && ["ALREADY_PAUSED", "NOT_PAUSED"].includes(error.message)) return apiError(error.message, 400);
    return apiError("FOCUS_NOT_FOUND_OR_CONFLICT", 409);
  }
}
