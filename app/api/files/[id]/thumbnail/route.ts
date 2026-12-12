import { ObjectId } from "mongodb";
import sharp from "sharp";
import { ownerFor, apiError } from "@/src/core/api/response";
import { fileCollection } from "@/src/modules/files/service";
import { storageAdapter } from "@/src/core/storage/adapter";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const { id } = await params;
  if (!ObjectId.isValid(id)) return apiError("NOT_FOUND", 404);
  const item = await fileCollection().findOne({ _id: new ObjectId(id), ownerId,
    uploadStatus: "ready", mime: { $in: ["image/png", "image/jpeg"] },
    deletedAt: { $exists: false } });
  if (!item) return apiError("NOT_FOUND", 404);
  try {
    const stream = await storageAdapter().get(ownerId, item.storageKey);
    const chunks: Buffer[] = [];
    let bytes = 0;
    for await (const chunk of stream) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      bytes += buffer.length;
      if (bytes > item.size || bytes > 25 * 1024 * 1024) throw new Error("IMAGE_SIZE_CHANGED");
      chunks.push(buffer);
    }
    const thumbnail = await sharp(Buffer.concat(chunks), { limitInputPixels: 40_000_000 })
      .rotate().resize(1280, 720, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 76, effort: 4 }).toBuffer();
    return new Response(new Uint8Array(thumbnail), { headers: {
      "Content-Type": "image/webp", "Content-Length": String(thumbnail.length),
      "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox; default-src 'none'",
    } });
  } catch { return apiError("THUMBNAIL_UNAVAILABLE", 503); }
}
