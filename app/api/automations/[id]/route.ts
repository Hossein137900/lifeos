import { apiError, ownerFor, parseBody } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { changeRule, ruleActionSchema } from "@/src/modules/automations/service";
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, ruleActionSchema);
  if (input instanceof Response) return input;
  try { return privateJson(await changeRule(ownerId, (await params).id, input)); }
  catch { return apiError("RULE_NOT_FOUND_OR_CONFLICT", 409); }
}
