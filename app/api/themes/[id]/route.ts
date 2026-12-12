import { z } from "zod";
import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { deleteTheme } from "@/src/design/preferences";

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, z.object({ operationId: z.uuid() }));
  if (input instanceof Response) return input;
  try { return privateJson((await deleteTheme(ownerId, (await params).id, input.operationId)).value); }
  catch { return apiError("THEME_NOT_FOUND", 404); }
}
