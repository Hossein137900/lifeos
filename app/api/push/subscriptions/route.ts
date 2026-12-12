import { apiError, ownerFor, parseBody } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { registerPushSubscription, removePushSubscription, subscriptionSchema, unsubscribeSchema } from "@/src/modules/notifications/push";

export async function PUT(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, subscriptionSchema);
  if (input instanceof Response) return input;
  try { return privateJson(await registerPushSubscription(ownerId, input)); }
  catch (error) { return apiError(error instanceof Error && error.message === "PUSH_NOT_CONFIGURED" ? "PUSH_NOT_CONFIGURED" : "PUSH_SAVE_FAILED", 503); }
}

export async function DELETE(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, unsubscribeSchema);
  if (input instanceof Response) return input;
  try { return privateJson(await removePushSubscription(ownerId, input)); }
  catch { return apiError("PUSH_REMOVE_FAILED", 503); }
}
