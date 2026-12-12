import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { bookmarkCollection, bookmarkDto, createBookmark, createBookmarkSchema } from "@/src/modules/bookmarks/service";

export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const items = await bookmarkCollection().find({ ownerId, deletedAt: { $exists: false } }).sort({ updatedAt: -1 }).limit(50).toArray();
  return privateJson({ items: items.map(bookmarkDto) });
}
export async function POST(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, createBookmarkSchema);
  if (input instanceof Response) return input;
  try { const result = await createBookmark(ownerId, input); return privateJson(result.value, { status: result.replayed ? 200 : 201 }); }
  catch { return apiError("BOOKMARK_CREATE_FAILED", 503); }
}
