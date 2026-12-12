import { z } from "zod";
import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { convertInbox, convertSchema } from "@/src/modules/inbox/service";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, convertSchema);
  if (input instanceof Response) return input;
  try { return privateJson((await convertInbox(ownerId, (await params).id, input)).value); }
  catch (error) {
    if (error instanceof Error && ["VERSION_CONFLICT", "INBOX_NOT_FOUND"].includes(error.message)) return apiError("NOT_FOUND_OR_CONFLICT", 409);
    if (error instanceof Error && ["INVALID_CONVERSION", "CONVERSION_UNAVAILABLE"].includes(error.message)) return apiError(error.message, 400);
    if (error instanceof z.ZodError) return apiError("INVALID_INPUT", 400, z.treeifyError(error));
    if (error instanceof Error && ["ACCOUNT_NOT_FOUND", "CURRENCY_PRECISION"].includes(error.message))
      return apiError(error.message, 400);
    return apiError("CONVERSION_FAILED", 503);
  }
}
