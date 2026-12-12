import { z } from "zod";
import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { buyItem, buySchema, correctBoughtItem, correctionSchema,
  undoUnpaidItem } from "@/src/modules/shopping/service";

const actionSchema = z.discriminatedUnion("action", [
  buySchema.extend({ action: z.literal("buy") }),
  z.object({ action: z.literal("undo"), expectedVersion: z.int().positive(), operationId: z.uuid() }),
  ...correctionSchema.options,
]);
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, actionSchema);
  if (input instanceof Response) return input;
  try { const result = input.action === "buy" ? await buyItem(ownerId, (await params).id, input)
    : input.action === "undo" ? await undoUnpaidItem(ownerId, (await params).id,
      input.expectedVersion, input.operationId)
      : await correctBoughtItem(ownerId, (await params).id, input);
    return privateJson(result.value); }
  catch (error) { return apiError(error instanceof Error ? error.message : "ITEM_ACTION_FAILED", 409); }
}
