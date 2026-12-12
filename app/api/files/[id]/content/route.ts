import { Readable } from "node:stream";
import { ObjectId } from "mongodb";
import { ownerFor, apiError } from "@/src/core/api/response";
import { fileCollection } from "@/src/modules/files/service";
import { storageAdapter } from "@/src/core/storage/adapter";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const { id } = await params;
  if (!ObjectId.isValid(id)) return apiError("NOT_FOUND", 404);
  const item = await fileCollection().findOne({ _id: new ObjectId(id), ownerId, uploadStatus: "ready",
    deletedAt: { $exists: false } });
  if (!item) return apiError("NOT_FOUND", 404);
  const rawRange = request.headers.get("range");
  let range: { start: number; end: number } | undefined;
  if (rawRange) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rawRange);
    if (!match) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${item.size}` } });
    const start = match[1] ? Number(match[1]) : Math.max(0, item.size - Number(match[2]));
    const end = match[2] && match[1] ? Number(match[2]) : item.size - 1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || start >= item.size)
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${item.size}` } });
    range = { start, end: Math.min(end, item.size - 1) };
  }
  try {
    const stream = await storageAdapter().get(ownerId, item.storageKey, range);
    const inline = item.mime === "application/pdf" || item.mime.startsWith("image/") || item.mime.startsWith("audio/");
    const headers = new Headers({ "Cache-Control": "private, no-store", "Content-Type": item.mime,
      "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox; default-src 'none'",
      "Accept-Ranges": "bytes", "Content-Length": String(range ? range.end - range.start + 1 : item.size),
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(item.filename)}` });
    if (range) headers.set("Content-Range", `bytes ${range.start}-${range.end}/${item.size}`);
    return new Response(Readable.toWeb(stream) as ReadableStream, { status: range ? 206 : 200, headers });
  } catch { return apiError("STORAGE_UNAVAILABLE", 503); }
}
