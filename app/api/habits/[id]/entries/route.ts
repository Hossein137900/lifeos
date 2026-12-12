import { ObjectId } from "mongodb";
import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { habitCollection, habitEntryCollection, habitEntrySchema, recordHabit } from "@/src/modules/habits/service";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const { id } = await params;
  if (!ObjectId.isValid(id)) return apiError("NOT_FOUND", 404);
  if (!await habitCollection().findOne({ _id: new ObjectId(id), ownerId, deletedAt: { $exists: false } })) return apiError("NOT_FOUND", 404);
  const entries = await habitEntryCollection().find({ ownerId, habitId: new ObjectId(id) }).sort({ occurrenceDate: -1 }).limit(90).toArray();
  return privateJson({ items: entries.map((item) => ({ id: item._id.toHexString(), occurrenceDate: item.occurrenceDate,
    count: item.count, version: item.version })) });
}
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, habitEntrySchema);
  if (input instanceof Response) return input;
  try { return privateJson((await recordHabit(ownerId, (await params).id, input)).value); }
  catch (error) {
    if (error instanceof Error && error.message === "HABIT_NOT_FOUND") return apiError("NOT_FOUND", 404);
    return apiError("NOT_FOUND_OR_CONFLICT", 409);
  }
}
