import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { convertNoteSchema, convertNoteSelection } from "@/src/modules/notes/convert";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, convertNoteSchema);
  if (input instanceof Response) return input;
  try { return privateJson((await convertNoteSelection(ownerId, (await params).id, input)).value, { status: 201 }); }
  catch (error) { return apiError(error instanceof Error && error.message === "VERSION_CONFLICT" ? "VERSION_CONFLICT" : "NOTE_NOT_FOUND_OR_INVALID_TEXT",
    error instanceof Error && error.message === "VERSION_CONFLICT" ? 409 : 404); }
}
