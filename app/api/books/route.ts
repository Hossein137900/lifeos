import { apiError, ownerFor, parseBody } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { bookSchema, createBook, listBooks } from "@/src/modules/library/service";

export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  return privateJson({ items: await listBooks(ownerId) });
}
export async function POST(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, bookSchema);
  if (input instanceof Response) return input;
  try { return privateJson(await createBook(ownerId, input), { status: 201 }); }
  catch { return apiError("BOOK_CREATE_FAILED", 400); }
}
