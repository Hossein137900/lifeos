import { apiError, ownerFor, parseBody } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { createRecord, listRecords, recordSchema } from "@/src/modules/collections/service";
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const url = new URL(request.url);
  const field = url.searchParams.get("field");
  const value = url.searchParams.get("value");
  if ((field === null) !== (value === null)) return apiError("INVALID_FILTER", 400);
  try {
    const result = await listRecords(ownerId, (await params).id, url.searchParams.get("q") ?? "",
      url.searchParams.get("cursor") ?? undefined, field !== null && value !== null ? { field, value } : undefined);
    return result ? privateJson(result) : apiError("NOT_FOUND", 404);
  } catch (error) {
    return apiError(error instanceof Error && error.message === "INVALID_CURSOR" ? "INVALID_CURSOR" : "INVALID_FILTER", 400);
  }
}
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, recordSchema);
  if (input instanceof Response) return input;
  try { return privateJson(await createRecord(ownerId, (await params).id, input), { status: 201 }); }
  catch { return apiError("RECORD_CREATE_FAILED", 400); }
}
