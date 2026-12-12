import { z } from "zod";
import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { entityRefSchema, createLink, listLinks } from "@/src/core/relations/service";

export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const url = new URL(request.url);
  const ref = entityRefSchema.safeParse({ type: url.searchParams.get("type"), id: url.searchParams.get("id") });
  const locale = url.searchParams.get("locale") === "en" ? "en" : "fa";
  if (!ref.success) return apiError("INVALID_INPUT", 400);
  const items = await listLinks(ownerId, ref.data, locale);
  if (!items) return apiError("NOT_FOUND", 404);
  return privateJson({ items });
}

export async function POST(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, z.object({ source: entityRefSchema, target: entityRefSchema,
    relationType: z.enum(["related", "attachment", "source", "supports"]), operationId: z.uuid() }));
  if (input instanceof Response) return input;
  try {
    const result = await createLink(ownerId, input);
    return privateJson(result.value, { status: result.replayed ? 200 : 201 });
  } catch (error) {
    if (error instanceof Error && ["ENTITY_NOT_FOUND", "SELF_LINK"].includes(error.message)) return apiError(error.message, 400);
    return apiError("LINK_CREATE_FAILED", 503);
  }
}
