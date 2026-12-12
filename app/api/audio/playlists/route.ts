import { apiError, ownerFor, parseBody } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { audioOverview, createPlaylist, playlistSchema } from "@/src/modules/audio/service";

export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  return privateJson((await audioOverview(ownerId)).playlists);
}
export async function POST(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, playlistSchema);
  if (input instanceof Response) return input;
  try { return privateJson(await createPlaylist(ownerId, input), { status: 201 }); }
  catch { return apiError("PLAYLIST_FAILED", 400); }
}
