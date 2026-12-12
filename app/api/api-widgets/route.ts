import { apiError, ownerFor, parseBody } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { apiWidgetSchema, createApiWidget, listApiWidgets } from "@/src/modules/collections/api-widgets";
export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  return ownerId instanceof Response ? ownerId : privateJson({ items: await listApiWidgets(ownerId) });
}
export async function POST(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, apiWidgetSchema);
  if (input instanceof Response) return input;
  try { return privateJson(await createApiWidget(ownerId, input), { status: 201 }); }
  catch { return apiError("API_WIDGET_CREATE_FAILED", 400); }
}
