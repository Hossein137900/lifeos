import { apiError, ownerFor, parseBody } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { getRecord, recordUpdateSchema, updateRecord } from "@/src/modules/collections/service";
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const item = await getRecord(ownerId, (await params).id);
  return item ? privateJson(item) : apiError("NOT_FOUND", 404);
}
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, recordUpdateSchema);
  if (input instanceof Response) return input;
  try { return privateJson(await updateRecord(ownerId, (await params).id, input)); }
  catch { return apiError("RECORD_UPDATE_FAILED", 409); }
}
