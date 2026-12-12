import { ObjectId } from "mongodb";
import { z } from "zod";
import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { noteCollection, noteDto, updateNote, updateNoteSchema, deleteNote } from "@/src/modules/notes/service";

type Context = { params: Promise<{ id: string }> };
export async function GET(request: Request, { params }: Context) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const { id } = await params;
  if (!ObjectId.isValid(id)) return apiError("NOT_FOUND", 404);
  const item = await noteCollection().findOne({ _id: new ObjectId(id), ownerId, deletedAt: { $exists: false } });
  return item ? privateJson(noteDto(item)) : apiError("NOT_FOUND", 404);
}
export async function PATCH(request: Request, { params }: Context) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, updateNoteSchema);
  if (input instanceof Response) return input;
  try { return privateJson((await updateNote(ownerId, (await params).id, input)).value); }
  catch (error) {
    if (error instanceof Error && error.message === "VERSION_CONFLICT") {
      const current = await noteCollection().findOne({ _id: new ObjectId((await params).id), ownerId, deletedAt: { $exists: false } });
      return apiError("VERSION_CONFLICT", 409, current ? noteDto(current) : null);
    }
    return apiError("NOT_FOUND", 404);
  }
}
export async function DELETE(request: Request, { params }: Context) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, z.object({ expectedVersion: z.int().positive(), operationId: z.uuid() }));
  if (input instanceof Response) return input;
  try { return privateJson((await deleteNote(ownerId, (await params).id, input.expectedVersion, input.operationId)).value); }
  catch { return apiError("NOT_FOUND_OR_CONFLICT", 409); }
}
