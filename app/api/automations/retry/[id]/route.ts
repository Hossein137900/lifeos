import { z } from "zod";
import { apiError, ownerFor, parseBody } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { retryAutomationEvent } from "@/src/modules/automations/service";
const schema = z.object({ expectedVersion: z.int().positive() });
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, schema);
  if (input instanceof Response) return input;
  try { return privateJson(await retryAutomationEvent(ownerId, (await params).id, input.expectedVersion)); }
  catch { return apiError("EVENT_NOT_FOUND_OR_CONFLICT", 409); }
}
