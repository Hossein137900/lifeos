import { ObjectId } from "mongodb";
import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { createReminder, reminderCollection, reminderDto, reminderSchema } from "@/src/modules/notifications/service";

export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const cursor = new URL(request.url).searchParams.get("cursor");
  if (cursor && !ObjectId.isValid(cursor)) return apiError("INVALID_CURSOR", 400);
  const items = await reminderCollection().find({ ownerId, deletedAt: { $exists: false },
    ...(cursor ? { _id: { $lt: new ObjectId(cursor) } } : {}) }).sort({ _id: -1 }).limit(31).toArray();
  return privateJson({ items: items.slice(0, 30).map(reminderDto),
    nextCursor: items.length > 30 ? items[29]._id.toHexString() : null });
}
export async function POST(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, reminderSchema);
  if (input instanceof Response) return input;
  try { const result = await createReminder(ownerId, input);
    return privateJson(result.value, { status: result.replayed ? 200 : 201 }); }
  catch (error) { return apiError(error instanceof Error ? error.message : "REMINDER_CREATE_FAILED", 400); }
}
