import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { createTransaction, manualTransactionSchema } from "@/src/modules/finance/service";

export async function POST(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, manualTransactionSchema);
  if (input instanceof Response) return input;
  try { const result = await createTransaction(ownerId, input);
    return privateJson(result.value, { status: result.replayed ? 200 : 201 }); }
  catch (error) { return apiError(error instanceof Error ? error.message : "TRANSACTION_CREATE_FAILED", 400); }
}
