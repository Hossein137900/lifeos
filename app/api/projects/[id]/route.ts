import { ObjectId } from "mongodb";
import { z } from "zod";
import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { projectCollection, projectDto, projectUpdateSchema, updateProject, deleteProject } from "@/src/modules/projects/service";

type Context = { params: Promise<{ id: string }> };
export async function GET(request: Request, { params }: Context) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const { id } = await params;
  if (!ObjectId.isValid(id)) return apiError("NOT_FOUND", 404);
  const item = await projectCollection().findOne({ _id: new ObjectId(id), ownerId, deletedAt: { $exists: false } });
  return item ? privateJson(projectDto(item)) : apiError("NOT_FOUND", 404);
}
export async function PATCH(request: Request, { params }: Context) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, projectUpdateSchema);
  if (input instanceof Response) return input;
  try { return privateJson((await updateProject(ownerId, (await params).id, input)).value); }
  catch (error) {
    if (error instanceof Error && error.message === "GOAL_NOT_FOUND") return apiError("GOAL_NOT_FOUND", 400);
    return apiError("NOT_FOUND_OR_CONFLICT", 409);
  }
}
export async function DELETE(request: Request, { params }: Context) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, z.object({ expectedVersion: z.int().positive(), operationId: z.uuid() }));
  if (input instanceof Response) return input;
  try { return privateJson((await deleteProject(ownerId, (await params).id, input.expectedVersion, input.operationId)).value); }
  catch (error) {
    if (error instanceof Error && error.message === "PROJECT_HAS_TASKS") return apiError("PROJECT_HAS_TASKS", 409);
    return apiError("NOT_FOUND_OR_CONFLICT", 409);
  }
}
