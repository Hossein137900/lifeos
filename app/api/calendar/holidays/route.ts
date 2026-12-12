import { apiError, ownerFor } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { validDateOnly } from "@/src/core/time/local-date";
import { listOfficialCalendarDays } from "@/src/modules/calendar/persian-calendar";

export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const url = new URL(request.url);
  const from = url.searchParams.get("from") || "";
  const through = url.searchParams.get("through") || "";
  if (!validDateOnly(from) || !validDateOnly(through) || from > through ||
    (Date.parse(`${through}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000 >= 42)
    return apiError("INVALID_RANGE", 400);
  try {
    return privateJson({ days: await listOfficialCalendarDays(from, through), source: "https://persian-calendar.ir/" });
  } catch {
    return privateJson({ error: "HOLIDAYS_UNAVAILABLE" }, { status: 503, headers: { "Retry-After": "60" } });
  }
}
