import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { settleTrade, tradeSettlementSchema } from "@/src/modules/trades/service";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, tradeSettlementSchema);
  if (input instanceof Response) return input;
  try {
    const result = await settleTrade(ownerId, (await params).id, input);
    return privateJson(result.value);
  } catch (error) {
    return apiError(error instanceof Error ? error.message : "TRADE_SETTLEMENT_FAILED", 409);
  }
}
