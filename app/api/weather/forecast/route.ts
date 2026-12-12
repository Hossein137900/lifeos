import { ownerFor, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { forecast, savedLocations } from "@/src/modules/weather/service";

export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const id = new URL(request.url).searchParams.get("location") || "tehran";
  const location = (await savedLocations(ownerId)).find((item) => item.id === id);
  if (!location) return apiError("LOCATION_NOT_FOUND", 404);
  const [weather, air] = await Promise.all([forecast(location, "weather"), forecast(location, "air")]);
  return privateJson({ location, weather, air });
}
