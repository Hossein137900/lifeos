import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { reverseTransaction, reversalSchema } from "@/src/modules/finance/service";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, reversalSchema);
  if (input instanceof Response) return input;
  try { return privateJson((await reverseTransaction(ownerId, (await params).id, input)).value); }
  catch (error) { return apiError(error instanceof Error && error.message === "CORRECT_AT_SOURCE" ? "CORRECT_AT_SOURCE" :
    "TRANSACTION_NOT_FOUND_OR_CONFLICT", error instanceof Error && error.message === "CORRECT_AT_SOURCE" ? 400 : 409); }
}
