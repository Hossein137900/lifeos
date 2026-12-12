import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { focusCollection, focusDto, startFocus, startFocusSchema } from "@/src/modules/focus/service";

export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const [active, history] = await Promise.all([
    focusCollection().findOne({ ownerId, active: true }),
    focusCollection().find({ ownerId, active: false }).sort({ startedAt: -1 }).limit(50).toArray(),
  ]);
  return privateJson({ active: active ? focusDto(active) : null, history: history.map((item) => focusDto(item)) });
}
export async function POST(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, startFocusSchema);
  if (input instanceof Response) return input;
  try { const result = await startFocus(ownerId, input); return privateJson(result.value, { status: result.replayed ? 200 : 201 }); }
  catch (error) {
    if (error instanceof Error && ["TASK_NOT_FOUND", "BOOK_NOT_FOUND"].includes(error.message)) return apiError(error.message, 404);
    if (error instanceof Error && error.message === "FOCUS_ALREADY_ACTIVE") return apiError(error.message, 409);
    return apiError("FOCUS_START_FAILED", 503);
  }
}
