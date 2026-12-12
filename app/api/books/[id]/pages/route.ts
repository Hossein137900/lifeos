import { apiError, ownerFor, parseBody } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { pageAction, pageActionSchema } from "@/src/modules/library/service";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, pageActionSchema);
  if (input instanceof Response) return input;
  try { return privateJson(await pageAction(ownerId, (await params).id, input)); }
  catch { return apiError("PAGE_ACTION_FAILED", 409); }
}
