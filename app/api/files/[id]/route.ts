import { ObjectId } from "mongodb";
import { z } from "zod";
import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { deleteFile, fileCollection, fileDto, fileUpdateSchema, updateFile } from "@/src/modules/files/service";

type Context = { params: Promise<{ id: string }> };
export async function GET(request: Request, { params }: Context) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const { id } = await params;
  if (!ObjectId.isValid(id)) return apiError("NOT_FOUND", 404);
  const item = await fileCollection().findOne({ _id: new ObjectId(id), ownerId, uploadStatus: "ready",
    deletedAt: { $exists: false } });
  return item ? privateJson(fileDto(item)) : apiError("NOT_FOUND", 404);
}
export async function PATCH(request: Request, { params }: Context) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, fileUpdateSchema);
  if (input instanceof Response) return input;
  try { return privateJson((await updateFile(ownerId, (await params).id, input)).value); }
  catch { return apiError("NOT_FOUND_OR_CONFLICT", 409); }
}
export async function DELETE(request: Request, { params }: Context) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, z.object({ expectedVersion: z.int().positive(), operationId: z.uuid() }));
  if (input instanceof Response) return input;
  try { return privateJson((await deleteFile(ownerId, (await params).id, input.expectedVersion, input.operationId)).value); }
  catch (error) { return apiError(error instanceof Error ? error.message : "NOT_FOUND_OR_CONFLICT", 409); }
}
