import { ownerFor, parseBody, apiError } from "@/src/core/api/response";
import { privateJson } from "@/src/core/auth/http";
import { accountSchema, createAccount, financeOverview } from "@/src/modules/finance/service";

export async function GET(request: Request) {
  const ownerId = await ownerFor(request);
  if (ownerId instanceof Response) return ownerId;
  return privateJson(await financeOverview(ownerId));
}
export async function POST(request: Request) {
  const ownerId = await ownerFor(request, true);
  if (ownerId instanceof Response) return ownerId;
  const input = await parseBody(request, accountSchema);
  if (input instanceof Response) return input;
  try { const result = await createAccount(ownerId, input);
    return privateJson(result.value, { status: result.replayed ? 200 : 201 }); }
  catch { return apiError("ACCOUNT_CREATE_FAILED", 400); }
}
