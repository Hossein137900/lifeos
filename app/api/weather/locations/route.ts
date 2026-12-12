import { ownerFor, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { defaultWeatherLocationId, saveLocation, savedLocations } from "@/src/modules/weather/service";

export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const items = await savedLocations(ownerId);
  return privateJson({ items, defaultLocationId: await defaultWeatherLocationId(ownerId, items) });
}
export async function POST(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const raw = await request.json().catch(() => null);
  try { const result = await saveLocation(ownerId, raw);
    return privateJson(result.value, { status: result.replayed ? 200 : 201 }); }
  catch (error) { return apiError(error instanceof Error ? error.message : "LOCATION_SAVE_FAILED", 400); }
}
