import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { createCalendarEvent, eventInputSchema } from "@/src/modules/calendar/service";

export async function POST(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, eventInputSchema);
  if (input instanceof Response) return input;
  try { const result = await createCalendarEvent(ownerId, input); return privateJson(result.value, { status: result.replayed ? 200 : 201 }); }
  catch (error) {
    if (error instanceof Error && ["INVALID_LOCAL_TIME", "LOCAL_TIME_UNRESOLVABLE", "WINDOW_TOO_LARGE"].includes(error.message)) return apiError(error.message, 400);
    return apiError("EVENT_CREATE_FAILED", 503);
  }
}
