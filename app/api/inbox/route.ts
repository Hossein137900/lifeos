import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { inboxCollection, inboxDto, captureInbox, captureSchema } from "@/src/modules/inbox/service";

export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const items = await inboxCollection().find({ ownerId, convertedTo: null, deletedAt: { $exists: false } })
    .sort({ createdAt: -1, _id: -1 }).limit(50).toArray();
  return privateJson({ items: items.map(inboxDto) });
}
export async function POST(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, captureSchema);
  if (input instanceof Response) return input;
  try { const result = await captureInbox(ownerId, input); return privateJson(result.value, { status: result.replayed ? 200 : 201 }); }
  catch (error) {
    if (error instanceof Error && ["ATTACHMENT_REQUIRED", "ATTACHMENT_NOT_FOUND"].includes(error.message)) return apiError(error.message, 400);
    return apiError("CAPTURE_FAILED", 503);
  }
}
