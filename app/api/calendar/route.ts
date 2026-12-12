import { ownerFor, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { listCalendar } from "@/src/modules/calendar/service";

export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const url = new URL(request.url);
  try { return privateJson(await listCalendar(ownerId, url.searchParams.get("from") || "", url.searchParams.get("through") || "",
    url.searchParams.get("locale") === "en" ? "en" : "fa")); }
  catch { return apiError("INVALID_RANGE", 400); }
}
