import { z } from "zod";
import { getDb } from "@/src/core/db/client";
import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { fetchBookmarkMetadata } from "@/src/modules/bookmarks/metadata";

const inputSchema = z.object({ url: z.string().url().max(2048) });
export async function POST(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, inputSchema);
  if (input instanceof Response) return input;
  const now = new Date();
  try {
    await getDb().collection("metadataFetches").updateOne({ ownerId, lastAt: { $lte: new Date(now.getTime() - 15000) } },
      { $set: { lastAt: now } }, { upsert: true });
  } catch { return apiError("METADATA_RATE_LIMITED", 429); }
  try { return privateJson(await fetchBookmarkMetadata(input.url)); }
  catch (error) {
    const known = new Set(["METADATA_URL_INVALID", "METADATA_URL_BLOCKED", "METADATA_DESTINATION_BLOCKED",
      "METADATA_UNAVAILABLE", "METADATA_TOO_LARGE", "METADATA_TIMEOUT", "METADATA_NOT_FOUND"]);
    const code = error instanceof Error && known.has(error.message) ? error.message : "METADATA_UNAVAILABLE";
    return apiError(code, 422);
  }
}
