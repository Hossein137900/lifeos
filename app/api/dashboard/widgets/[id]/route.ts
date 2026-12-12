import { apiError, ownerFor } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { widgetData, widgetIds, type WidgetId } from "@/src/modules/dashboard/service";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const { id } = await params;
  if (!widgetIds.includes(id as WidgetId)) return apiError("WIDGET_NOT_FOUND", 404);
  try { return privateJson(await widgetData(ownerId, id as WidgetId)); }
  catch { return apiError("WIDGET_UNAVAILABLE", 503); }
}
