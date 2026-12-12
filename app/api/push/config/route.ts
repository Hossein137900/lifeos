import { ownerFor } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { pushConfig } from "@/src/modules/notifications/push";

export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  return privateJson(pushConfig());
}
