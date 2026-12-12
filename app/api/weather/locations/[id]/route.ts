import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { changeLocation, locationActionSchema } from "@/src/modules/weather/service";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, locationActionSchema);
  if (input instanceof Response) return input;
  try { return privateJson((await changeLocation(ownerId, (await params).id, input)).value); }
  catch { return apiError("LOCATION_NOT_FOUND_OR_CONFLICT", 409); }
}
