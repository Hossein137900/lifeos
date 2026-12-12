import { apiError, ownerFor } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { readApiWidget } from "@/src/modules/collections/api-widgets";
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const item = await readApiWidget(ownerId, (await params).id);
  return item ? privateJson(item) : apiError("NOT_FOUND", 404);
}
