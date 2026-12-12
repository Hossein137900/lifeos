import { apiError, ownerFor, parseBody } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { collectionSchema, createCollection, listCollections } from "@/src/modules/collections/service";
export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  return ownerId instanceof Response ? ownerId : privateJson({ items: await listCollections(ownerId) });
}
export async function POST(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, collectionSchema);
  if (input instanceof Response) return input;
  try { return privateJson(await createCollection(ownerId, input), { status: 201 }); }
  catch { return apiError("COLLECTION_CREATE_FAILED", 400); }
}
