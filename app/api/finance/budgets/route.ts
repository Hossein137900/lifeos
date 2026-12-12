import { z } from "zod";
import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { budgetReport, budgetSchema, saveBudget } from "@/src/modules/finance/service";

export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const params = new URL(request.url).searchParams;
  const parsed = z.object({ start: z.iso.date(), end: z.iso.date() })
    .safeParse({ start: params.get("start"), end: params.get("end") });
  if (!parsed.success || parsed.data.end < parsed.data.start) return apiError("INVALID_PERIOD", 400);
  return privateJson({ items: await budgetReport(ownerId, parsed.data.start, parsed.data.end) });
}
export async function POST(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, budgetSchema);
  if (input instanceof Response) return input;
  try { const result = await saveBudget(ownerId, input);
    return privateJson(result.value, { status: result.replayed ? 200 : 201 }); }
  catch { return apiError("BUDGET_SAVE_FAILED", 400); }
}
