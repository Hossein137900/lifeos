import { apiError, ownerFor, parseBody } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { progressSchema, saveProgress } from "@/src/modules/audio/service";

export async function PUT(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, progressSchema);
  if (input instanceof Response) return input;
  try { return privateJson(await saveProgress(ownerId, input)); }
  catch { return apiError("PROGRESS_FAILED", 409); }
}
