import { ownerFor } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { marketOverview } from "@/src/modules/market/service";

export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  return privateJson(await marketOverview(ownerId));
}
