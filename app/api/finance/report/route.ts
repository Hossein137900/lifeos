import { ownerFor, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { periodReport, periodReportQuerySchema } from "@/src/modules/finance/service";

export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const url = new URL(request.url);
  const parsed = periodReportQuerySchema.safeParse({ accountId: url.searchParams.get("accountId"),
    start: url.searchParams.get("start"), end: url.searchParams.get("end") });
  if (!parsed.success) return apiError("INVALID_REPORT_QUERY", 400);
  try { return privateJson(await periodReport(ownerId, parsed.data)); }
  catch (error) { return apiError(error instanceof Error ? error.message : "REPORT_FAILED", 400); }
}
