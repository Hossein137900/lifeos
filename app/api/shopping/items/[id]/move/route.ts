import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { moveSchema, moveWishToShopping } from "@/src/modules/shopping/service";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, moveSchema);
  if (input instanceof Response) return input;
  try { return privateJson((await moveWishToShopping(ownerId, (await params).id, input)).value); }
  catch (error) { return apiError(error instanceof Error && error.message === "CURRENCY_MISMATCH" ? "CURRENCY_MISMATCH" :
    "ITEM_NOT_FOUND_OR_CONFLICT", error instanceof Error && error.message === "CURRENCY_MISMATCH" ? 400 : 409); }
}
