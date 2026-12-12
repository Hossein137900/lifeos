import { apiError, ownerFor, parseBody } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { createModeSchedule, modeScheduleSchema } from "@/src/modules/modes/service";

export async function POST(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, modeScheduleSchema);
  if (input instanceof Response) return input;
  try {
    const result = await createModeSchedule(ownerId, input);
    return privateJson(result.value, { status: result.replayed ? 200 : 201 });
  } catch (error) {
    return apiError(error instanceof Error ? error.message : "MODE_SCHEDULE_CREATE_FAILED", 409);
  }
}
