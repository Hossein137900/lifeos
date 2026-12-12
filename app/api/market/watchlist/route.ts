import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { setWatchlist, watchlistSchema } from "@/src/modules/market/service";

export async function PUT(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, watchlistSchema);
  if (input instanceof Response) return input;
  try { return privateJson((await setWatchlist(ownerId, input)).value); }
  catch { return apiError("WATCHLIST_SAVE_FAILED", 400); }
}
