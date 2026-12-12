import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { changeAlert, alertActionSchema } from "@/src/modules/market/service";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, alertActionSchema);
  if (input instanceof Response) return input;
  try { return privateJson((await changeAlert(ownerId, (await params).id, input)).value); }
  catch { return apiError("ALERT_NOT_FOUND_OR_CONFLICT", 409); }
}
