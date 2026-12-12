import { apiError, ownerFor, parseBody } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { editGoalPlanStep, planStepEditSchema } from "@/src/modules/goals/action-plan";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string; stepId: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, planStepEditSchema);
  if (input instanceof Response) return input;
  const { id, stepId } = await params;
  try { return privateJson((await editGoalPlanStep(ownerId, id, stepId, input)).value); }
  catch (error) {
    if (error instanceof Error && ["GOAL_NOT_FOUND", "PLAN_STEP_NOT_FOUND"].includes(error.message))
      return apiError("NOT_FOUND", 404);
    if (error instanceof Error && error.message === "STEP_OUTSIDE_GOAL_DATES")
      return apiError(error.message, 400);
    if (error instanceof Error && ["VERSION_CONFLICT", "PLAN_STEP_NOT_OPEN", "PLAN_DATE_CONFLICT"].includes(error.message))
      return apiError(error.message, 409);
    if (error instanceof Error && "code" in error && error.code === 11000)
      return apiError("PLAN_DATE_CONFLICT", 409);
    return apiError("PLAN_STEP_UPDATE_FAILED", 503);
  }
}
