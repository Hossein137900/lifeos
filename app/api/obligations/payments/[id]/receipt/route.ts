import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { attachPaymentReceipt, paymentReceiptSchema } from "@/src/modules/obligations/service";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, paymentReceiptSchema);
  if (input instanceof Response) return input;
  try {
    const result = await attachPaymentReceipt(ownerId, (await params).id, input);
    return privateJson(result.value, { status: result.replayed ? 200 : 201 });
  } catch (error) {
    return apiError(error instanceof Error ? error.message : "PAYMENT_RECEIPT_FAILED", 409);
  }
}
