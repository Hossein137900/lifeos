import { apiError, ownerFor, parseBody } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { displaySchema, getBook, updateDisplay } from "@/src/modules/library/service";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const book = await getBook(ownerId, (await params).id);
  return book ? privateJson(book) : apiError("NOT_FOUND", 404);
}
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, displaySchema);
  if (input instanceof Response) return input;
  try { return privateJson(await updateDisplay(ownerId, (await params).id, input)); }
  catch { return apiError("BOOK_NOT_FOUND_OR_CONFLICT", 409); }
}
