import { apiError, ownerFor, parseBody } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { correctReadingSession, sessionCorrectionSchema } from "@/src/modules/library/service";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string; sessionId: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, sessionCorrectionSchema);
  if (input instanceof Response) return input;
  const { id, sessionId } = await params;
  try { return privateJson(await correctReadingSession(ownerId, id, sessionId, input)); }
  catch (error) {
    if (error instanceof Error && ["BOOK_NOT_FOUND", "SESSION_NOT_FOUND"].includes(error.message))
      return apiError("NOT_FOUND", 404);
    if (error instanceof Error && error.message === "INVALID_PAGE") return apiError("INVALID_PAGE", 400);
    if (error instanceof Error && ["VERSION_CONFLICT", "SESSION_NOT_FINISHED"].includes(error.message))
      return apiError(error.message, 409);
    return apiError("SESSION_CORRECTION_FAILED", 503);
  }
}
