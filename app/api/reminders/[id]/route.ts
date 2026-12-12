import { z } from "zod";
import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { cancelReminder } from "@/src/modules/notifications/service";

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, z.object({ expectedVersion: z.int().positive(), operationId: z.uuid() }));
  if (input instanceof Response) return input;
  try { return privateJson((await cancelReminder(ownerId, (await params).id, input.expectedVersion, input.operationId)).value); }
  catch { return apiError("NOT_FOUND_OR_CONFLICT", 409); }
}
