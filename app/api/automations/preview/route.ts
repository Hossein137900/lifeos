import { apiError, ownerFor, parseBody } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { previewRule, ruleSchema } from "@/src/modules/automations/service";
export async function POST(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, ruleSchema);
  if (input instanceof Response) return input;
  try { return privateJson(await previewRule(ownerId, input)); }
  catch { return apiError("PREVIEW_FAILED", 400); }
}
