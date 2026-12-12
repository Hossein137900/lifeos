import { apiError, ownerFor, parseBody } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { applyGoalPlan, listGoalPlanSteps, planApplySchema } from "@/src/modules/goals/action-plan";
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  try { return privateJson({ items: await listGoalPlanSteps(ownerId, (await params).id) }); }
  catch { return apiError("NOT_FOUND", 404); }
}
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, planApplySchema);
  if (input instanceof Response) return input;
  try { return privateJson(await applyGoalPlan(ownerId, (await params).id, input)); }
  catch { return apiError("PLAN_APPLY_FAILED", 409); }
}
