import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { createProject, projectCollection, projectDto, projectInputSchema } from "@/src/modules/projects/service";

export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const items = await projectCollection().find({ ownerId, deletedAt: { $exists: false } }).sort({ updatedAt: -1 }).limit(50).toArray();
  return privateJson({ items: items.map(projectDto) });
}
export async function POST(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, projectInputSchema);
  if (input instanceof Response) return input;
  try { const result = await createProject(ownerId, input); return privateJson(result.value, { status: result.replayed ? 200 : 201 }); }
  catch (error) { return apiError(error instanceof Error && error.message === "GOAL_NOT_FOUND" ? "GOAL_NOT_FOUND" : "PROJECT_CREATE_FAILED", 400); }
}
