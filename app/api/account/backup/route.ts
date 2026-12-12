import { apiError, ownerFor } from "@/src/core/api/response";
import { exportBackup, exportCsv, MAX_BACKUP_BYTES, previewBackup, restoreBackup } from "@/src/core/account/portability";
import { csvCollections } from "@/src/core/account/portability";

function attachment(filename: string, type: string, body: string): Response {
  return new Response(body, { headers: { "Content-Type": type, "Content-Disposition": `attachment; filename="${filename}"`,
    "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}
function code(error: unknown): string { return error instanceof Error ? error.message : "BACKUP_FAILED"; }
async function boundedBody(request: Request): Promise<string> {
  if (Number(request.headers.get("content-length")) > MAX_BACKUP_BYTES) throw new Error("BACKUP_TOO_LARGE");
  const reader = request.body?.getReader();
  if (!reader) throw new Error("BACKUP_EMPTY");
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BACKUP_BYTES) { await reader.cancel(); throw new Error("BACKUP_TOO_LARGE"); }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  const url = new URL(request.url);
  const format = url.searchParams.get("format") || "json";
  try {
    if (format === "json") return attachment("lifeos-backup.json", "application/json; charset=utf-8", await exportBackup(ownerId));
    if (format === "csv") {
      const collection = url.searchParams.get("collection") || "";
      if (!csvCollections.includes(collection as typeof csvCollections[number])) return apiError("CSV_COLLECTION_INVALID", 400);
      return attachment(`lifeos-${collection}.csv`, "text/csv; charset=utf-8", "\uFEFF" + await exportCsv(ownerId, collection));
    }
    return apiError("FORMAT_INVALID", 400);
  } catch (error) { return apiError(code(error), 400); }
}

export async function POST(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const action = new URL(request.url).searchParams.get("action");
  if (action !== "preview" && action !== "restore") return apiError("ACTION_INVALID", 400);
  try {
    const raw = await boundedBody(request);
    return Response.json(action === "preview" ? await previewBackup(ownerId, raw) : await restoreBackup(ownerId, raw),
      { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return apiError(code(error), 400); }
}
