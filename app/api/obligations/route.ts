import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { createObligation, obligationSchema, obligationsOverview } from "@/src/modules/obligations/service";

export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  return privateJson(await obligationsOverview(ownerId));
}
export async function POST(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, obligationSchema);
  if (input instanceof Response) return input;
  try { const result = await createObligation(ownerId, input);
    return privateJson(result.value, { status: result.replayed ? 200 : 201 }); }
  catch (error) { return apiError(error instanceof Error ? error.message : "OBLIGATION_CREATE_FAILED", 400); }
}
