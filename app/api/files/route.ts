import { ObjectId } from "mongodb";
import { ownerFor, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { fileCollection, fileDto, MAX_FILE_BYTES, uploadFile } from "@/src/modules/files/service";

export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const cursor = new URL(request.url).searchParams.get("cursor");
  if (cursor && !ObjectId.isValid(cursor)) return apiError("INVALID_CURSOR", 400);
  const rows = await fileCollection().find({ ownerId, uploadStatus: "ready", deletedAt: { $exists: false },
    ...(cursor ? { _id: { $lt: new ObjectId(cursor) } } : {}) }).sort({ _id: -1 }).limit(31).toArray();
  return privateJson({ items: rows.slice(0, 30).map(fileDto),
    nextCursor: rows.length > 30 ? rows[29]._id.toHexString() : null });
}
export async function POST(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const length = Number(request.headers.get("content-length"));
  if (!Number.isSafeInteger(length) || length < 1 || length > MAX_FILE_BYTES + 1024 * 1024)
    return apiError("FILE_SIZE_INVALID", 413);
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || file.size > MAX_FILE_BYTES) return apiError("FILE_REQUIRED", 400);
  const raw = { operationId: form?.get("operationId"), filename: form?.get("filename") || file.name,
    tags: String(form?.get("tags") || "").split(",").map((value) => value.trim()).filter(Boolean) };
  try { const result = await uploadFile(ownerId, raw, Buffer.from(await file.arrayBuffer()));
    return privateJson(result.value, { status: result.replayed ? 200 : 201 }); }
  catch (error) { return apiError(error instanceof Error ? error.message : "UPLOAD_FAILED", 400); }
}
