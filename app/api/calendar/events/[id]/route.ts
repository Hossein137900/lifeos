import { ObjectId } from "mongodb";
import { z } from "zod";
import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { eventCollection, eventDto, seriesCollection, eventUpdateSchema, updateCalendarEvent, deleteCalendarEvent } from "@/src/modules/calendar/service";

type Context = { params: Promise<{ id: string }> };
export async function GET(request: Request, { params }: Context) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const { id } = await params;
  if (!ObjectId.isValid(id)) return apiError("NOT_FOUND", 404);
  const item = await eventCollection().findOne({ _id: new ObjectId(id), ownerId, deletedAt: { $exists: false } });
  if (!item) return apiError("NOT_FOUND", 404);
  const series = item.recurrenceId ? await seriesCollection().findOne({ _id: item.recurrenceId, ownerId, deletedAt: { $exists: false } }) : null;
  return privateJson({ ...eventDto(item), recurrence: series ? { calendar: series.calendar, frequency: series.frequency,
    interval: series.interval, weekdays: series.weekdays, monthEndPolicy: series.monthEndPolicy, untilDate: series.untilDate } : null });
}
export async function PATCH(request: Request, { params }: Context) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, eventUpdateSchema);
  if (input instanceof Response) return input;
  try { return privateJson((await updateCalendarEvent(ownerId, (await params).id, input)).value); }
  catch { return apiError("EVENT_NOT_FOUND_OR_CONFLICT", 409); }
}
export async function DELETE(request: Request, { params }: Context) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, z.object({ expectedVersion: z.int().positive(), operationId: z.uuid() }));
  if (input instanceof Response) return input;
  try { return privateJson((await deleteCalendarEvent(ownerId, (await params).id, input.expectedVersion, input.operationId)).value); }
  catch { return apiError("EVENT_NOT_FOUND_OR_CONFLICT", 409); }
}
