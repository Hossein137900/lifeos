import { apiError, ownerFor, parseBody } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { defaultLocationSchema, setDefaultWeatherLocation } from "@/src/modules/weather/service";

export async function POST(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, defaultLocationSchema);
  if (input instanceof Response) return input;
  try { return privateJson((await setDefaultWeatherLocation(ownerId, input)).value); }
  catch (error) {
    if (error instanceof Error && error.message === "LOCATION_NOT_FOUND") return apiError("NOT_FOUND", 404);
    return apiError("WEATHER_DEFAULT_FAILED", 503);
  }
}
