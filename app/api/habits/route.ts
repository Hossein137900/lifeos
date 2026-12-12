import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { getPreferences } from "@/src/design/preferences";
import { localDate } from "@/src/core/time/local-date";
import { createHabit, createHabitSchema, habitCollection, habitSummary } from "@/src/modules/habits/service";

export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const preferences = await getPreferences(ownerId);
  const today = localDate(new Date(), preferences.timezone);
  const habits = await habitCollection().find({ ownerId, deletedAt: { $exists: false } }).sort({ updatedAt: -1 }).limit(50).toArray();
  const items = await Promise.all(habits.map((item) => habitSummary(ownerId, item, today)));
  return privateJson({ items, today, timezone: preferences.timezone });
}
export async function POST(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, createHabitSchema);
  if (input instanceof Response) return input;
  try { const result = await createHabit(ownerId, input); return privateJson(result.value, { status: result.replayed ? 200 : 201 }); }
  catch (error) {
    if (error instanceof Error && error.message === "GOAL_NOT_FOUND") return apiError("GOAL_NOT_FOUND", 400);
    return apiError("HABIT_CREATE_FAILED", 503);
  }
}
