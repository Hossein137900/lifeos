import { z } from "zod";
import { ObjectId } from "mongodb";
import { ownerFor, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { notificationCollection, notificationDto } from "@/src/modules/notifications/service";

export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const url = new URL(request.url);
  const parsed = z.object({ cursor: z.string().regex(/^[0-9a-f]{24}$/i).optional(),
    unread: z.enum(["true", "false"]).optional() }).safeParse(Object.fromEntries(url.searchParams));
  if (!parsed.success) return apiError("INVALID_QUERY", 400);
  const cursor = parsed.data.cursor ? new ObjectId(parsed.data.cursor) : null;
  const filter = { ownerId, ...(cursor ? { _id: { $lt: cursor } } : {}),
    ...(parsed.data.unread === "true" ? { readAt: null } : {}) };
  const rows = await notificationCollection().find(filter).sort({ _id: -1 }).limit(31).toArray();
  return privateJson({ items: rows.slice(0, 30).map((item) => notificationDto(item)),
    nextCursor: rows.length > 30 ? rows[29]._id.toHexString() : null });
}
