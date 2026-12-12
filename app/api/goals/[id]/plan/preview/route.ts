import { apiError, ownerFor, parseBody } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { planPreviewSchema, previewGoalPlan } from "@/src/modules/goals/action-plan";
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, planPreviewSchema);
  if (input instanceof Response) return input;
  try { return privateJson(await previewGoalPlan(ownerId, (await params).id, input)); }
  catch { return apiError("PLAN_PREVIEW_FAILED", 400); }
}
