import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { correctTrade, tradeCorrectionSchema } from "@/src/modules/trades/service";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, tradeCorrectionSchema);
  if (input instanceof Response) return input;
  try {
    const result = await correctTrade(ownerId, (await params).id, input);
    return privateJson(result.value);
  } catch (error) {
    return apiError(error instanceof Error ? error.message : "TRADE_CORRECTION_FAILED", 409);
  }
}
