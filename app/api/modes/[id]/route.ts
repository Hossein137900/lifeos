import { apiError, ownerFor, parseBody } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { modeAction, modeActionSchema } from "@/src/modules/modes/service";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, modeActionSchema);
  if (input instanceof Response) return input;
  try { return privateJson(await modeAction(ownerId, (await params).id, input)); }
  catch { return apiError("MODE_NOT_FOUND_OR_CONFLICT", 409); }
}
