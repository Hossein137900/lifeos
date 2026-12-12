import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { notificationPreferences, preferenceSchema, setNotificationPreferences } from "@/src/modules/notifications/service";

export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  return privateJson(await notificationPreferences(ownerId));
}
export async function PUT(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, preferenceSchema);
  if (input instanceof Response) return input;
  try { return privateJson(await setNotificationPreferences(ownerId, input)); }
  catch { return apiError("PREFERENCES_SAVE_FAILED", 503); }
}
