import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { localDate } from "@/src/core/time/local-date";
import { getPreferences } from "@/src/design/preferences";
import { createRoutine, createRoutineSchema, listRoutines } from "@/src/modules/habits/routines";

export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  return privateJson({ items: await listRoutines(ownerId, localDate(new Date(), (await getPreferences(ownerId)).timezone)) });
}
export async function POST(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, createRoutineSchema);
  if (input instanceof Response) return input;
  try { return privateJson((await createRoutine(ownerId, input)).value, { status: 201 }); }
  catch { return apiError("ROUTINE_CREATE_FAILED", 503); }
}
