import { apiError, ownerFor, parseBody } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { createMode, modeSchema, modesOverview } from "@/src/modules/modes/service";

export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  return privateJson(await modesOverview(ownerId));
}
export async function POST(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, modeSchema);
  if (input instanceof Response) return input;
  try { return privateJson(await createMode(ownerId, input), { status: 201 }); }
  catch { return apiError("MODE_CREATE_FAILED", 400); }
}
