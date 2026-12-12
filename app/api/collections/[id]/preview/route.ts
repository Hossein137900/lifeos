import { apiError, ownerFor, parseBody } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { previewSchemaChange, schemaChangeSchema } from "@/src/modules/collections/service";
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, schemaChangeSchema);
  if (input instanceof Response) return input;
  try { return privateJson(await previewSchemaChange(ownerId, (await params).id, input)); }
  catch { return apiError("SCHEMA_PREVIEW_FAILED", 409); }
}
