import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { changeObligation, obligationActionSchema } from "@/src/modules/obligations/service";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, obligationActionSchema);
  if (input instanceof Response) return input;
  try { return privateJson((await changeObligation(ownerId, (await params).id, input)).value); }
  catch (error) { return apiError(error instanceof Error ? error.message : "OBLIGATION_ACTION_FAILED", 409); }
}
