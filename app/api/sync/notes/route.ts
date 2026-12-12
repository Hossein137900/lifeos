import { ObjectId } from "mongodb";
import { z } from "zod";
import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { noteCollection, noteDto, updateNote, deleteNote } from "@/src/modules/notes/service";

const operation = z.object({ operationId: z.uuid(), entityId: z.string().regex(/^[0-9a-f]{24}$/i),
  action: z.enum(["update", "delete"]), expectedVersion: z.int().positive(),
  payload: z.record(z.string(), z.unknown()).default({}) });
const batch = z.object({ operations: z.array(operation).min(1).max(20) });

export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const cursor = new URL(request.url).searchParams.get("cursor");
  let filter = {};
  if (cursor) {
    let decoded: string;
    try { decoded = Buffer.from(cursor, "base64url").toString("utf8"); }
    catch { return apiError("CURSOR_INVALID", 400); }
    const [instant, id] = decoded.split("|");
    if (!instant || !id || !Number.isFinite(Date.parse(instant)) || !ObjectId.isValid(id))
      return apiError("CURSOR_INVALID", 400);
    filter = { $or: [{ updatedAt: { $gt: new Date(instant) } },
      { updatedAt: new Date(instant), _id: { $gt: new ObjectId(id) } }] };
  }
  const items = await noteCollection().find({ ownerId, ...filter }).sort({ updatedAt: 1, _id: 1 }).limit(50).toArray();
  const last = items.at(-1);
  return privateJson({ items: items.map((item) => ({ ...noteDto(item), deleted: Boolean(item.deletedAt) })),
    nextCursor: last ? Buffer.from(`${last.updatedAt.toISOString()}|${last._id.toHexString()}`).toString("base64url") : null });
}

export async function POST(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, batch);
  if (input instanceof Response) return input;
  const results: Array<{ operationId: string; status: string; value?: unknown; remote?: unknown }> = [];
  for (const item of input.operations) {
    try {
      if (item.action === "delete") {
        const result = await deleteNote(ownerId, item.entityId, item.expectedVersion, item.operationId);
        results.push({ operationId: item.operationId, status: "synced", value: result.value });
      } else {
        const result = await updateNote(ownerId, item.entityId, { ...item.payload,
          expectedVersion: item.expectedVersion, operationId: item.operationId });
        results.push({ operationId: item.operationId, status: "synced", value: result.value });
      }
    } catch (error) {
      if (error instanceof Error && error.message === "VERSION_CONFLICT") {
        const remote = await noteCollection().findOne({ _id: new ObjectId(item.entityId), ownerId });
        results.push({ operationId: item.operationId, status: "conflict", remote: remote ?
          { ...noteDto(remote), deleted: Boolean(remote.deletedAt) } : null });
      } else results.push({ operationId: item.operationId, status: "failed" });
    }
  }
  return privateJson({ results });
}
