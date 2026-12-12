import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { noteCollection, noteDto, createNote, createNoteSchema } from "@/src/modules/notes/service";

export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const url = new URL(request.url);
  const journalDate = url.searchParams.get("journalDate");
  if (journalDate && !/^\d{4}-\d{2}-\d{2}$/.test(journalDate)) return apiError("INVALID_DATE", 400);
  const items = await noteCollection().find({ ownerId, deletedAt: { $exists: false }, ...(journalDate ? { journalDate } : {}) })
    .sort({ updatedAt: -1, _id: -1 }).limit(50).toArray();
  return privateJson({ items: items.map(noteDto) });
}
export async function POST(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, createNoteSchema);
  if (input instanceof Response) return input;
  try { const result = await createNote(ownerId, input); return privateJson(result.value, { status: result.replayed ? 200 : 201 }); }
  catch { return apiError("NOTE_CREATE_FAILED", 503); }
}
