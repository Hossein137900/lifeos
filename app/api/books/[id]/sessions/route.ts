import { apiError, ownerFor, parseBody } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { listReadingSessions, readingSession, sessionSchema } from "@/src/modules/library/service";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  try { return privateJson(await listReadingSessions(ownerId, (await params).id,
    new URL(request.url).searchParams.get("cursor") ?? undefined)); }
  catch (error) {
    if (error instanceof Error && error.message === "INVALID_CURSOR") return apiError("INVALID_CURSOR", 400);
    return apiError("NOT_FOUND", 404);
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, sessionSchema);
  if (input instanceof Response) return input;
  try { return privateJson(await readingSession(ownerId, (await params).id, input)); }
  catch { return apiError("READING_SESSION_FAILED", 409); }
}
