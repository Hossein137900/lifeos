import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { createAlert, alertSchema } from "@/src/modules/market/service";

export async function POST(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, alertSchema);
  if (input instanceof Response) return input;
  try { const result = await createAlert(ownerId, input);
    return privateJson(result.value, { status: result.replayed ? 200 : 201 }); }
  catch { return apiError("ALERT_CREATE_FAILED", 400); }
}
