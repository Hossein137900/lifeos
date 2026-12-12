import { z } from "zod";
import { ownerFor, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { searchLocations } from "@/src/modules/weather/service";

export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const params = new URL(request.url).searchParams;
  const parsed = z.object({ q: z.string().trim().min(2).max(80), locale: z.enum(["fa", "en"]) })
    .safeParse({ q: params.get("q"), locale: params.get("locale") });
  if (!parsed.success) return apiError("INVALID_QUERY", 400);
  try { return privateJson({ items: await searchLocations(parsed.data.q, parsed.data.locale) }); }
  catch (error) { return apiError(error instanceof Error ? error.message : "GEOCODE_UNAVAILABLE", 503); }
}
