import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { createItem, itemSchema } from "@/src/modules/shopping/service";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, itemSchema);
  if (input instanceof Response) return input;
  try { const result = await createItem(ownerId, (await params).id, input);
    return privateJson(result.value, { status: result.replayed ? 200 : 201 }); }
  catch (error) { return apiError(error instanceof Error ? error.message : "ITEM_CREATE_FAILED", 400); }
}
