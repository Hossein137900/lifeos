import { apiError, ownerFor, parseBody } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { dashboardConfig, dashboardSchema, dashboardSummary, saveDashboard } from "@/src/modules/dashboard/service";

export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const [config, summary] = await Promise.all([dashboardConfig(ownerId), dashboardSummary(ownerId)]);
  return privateJson({ ...config, summary });
}
export async function PUT(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, dashboardSchema);
  if (input instanceof Response) return input;
  try { return privateJson(await saveDashboard(ownerId, input)); }
  catch (error) { return apiError(error instanceof Error && error.message === "VERSION_CONFLICT" ? "VERSION_CONFLICT" : "SAVE_FAILED", 409); }
}
