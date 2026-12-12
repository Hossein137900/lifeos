import { apiError, ownerFor, parseBody } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { automationOverview, createRule, ruleSchema } from "@/src/modules/automations/service";
export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  return ownerId instanceof Response ? ownerId : privateJson(await automationOverview(ownerId));
}
export async function POST(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, ruleSchema);
  if (input instanceof Response) return input;
  try { return privateJson(await createRule(ownerId, input), { status: 201 }); }
  catch { return apiError("RULE_CREATE_FAILED", 400); }
}
