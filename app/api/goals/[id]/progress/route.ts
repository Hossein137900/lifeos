import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { addManualProgress, manualProgressSchema } from "@/src/modules/goals/manage";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, manualProgressSchema);
  if (input instanceof Response) return input;
  try { return privateJson((await addManualProgress(ownerId, (await params).id, input)).value, { status: 201 }); }
  catch (error) {
    if (error instanceof Error && ["GOAL_NOT_FOUND", "ZERO_PROGRESS", "INVALID_DECIMAL"].includes(error.message)) return apiError(error.message, 400);
    return apiError("PROGRESS_CREATE_FAILED", 503);
  }
}
