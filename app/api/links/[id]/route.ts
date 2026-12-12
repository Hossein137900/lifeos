import { z } from "zod";
import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { removeLink } from "@/src/core/relations/service";

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, z.object({ expectedVersion: z.int().positive() }));
  if (input instanceof Response) return input;
  const { id } = await params;
  if (!await removeLink(ownerId, id, input.expectedVersion)) return apiError("NOT_FOUND_OR_CONFLICT", 409);
  return privateJson({ removed: true });
}
