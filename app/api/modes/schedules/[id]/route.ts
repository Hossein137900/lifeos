import { apiError, ownerFor, parseBody } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { changeModeSchedule, modeScheduleActionSchema } from "@/src/modules/modes/service";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, modeScheduleActionSchema);
  if (input instanceof Response) return input;
  try {
    const result = await changeModeSchedule(ownerId, (await params).id, input);
    return privateJson(result.value);
  } catch (error) {
    return apiError(error instanceof Error ? error.message : "MODE_SCHEDULE_NOT_FOUND_OR_CONFLICT", 409);
  }
}
