import { z } from "zod";
import { denied, privateJson, sameOrigin } from "@/src/core/auth/http";
import { requestOwner } from "@/src/core/auth/session";

export const operationIdSchema = z.uuid();
export const expectedVersionSchema = z.int().positive();

export function apiError(code: string, status: number, details?: unknown): Response {
  return privateJson({ error: code, requestId: crypto.randomUUID(), ...(details ? { details } : {}) }, { status });
}

export async function ownerFor(request: Request, mutation = false): Promise<string | Response> {
  if (mutation && !sameOrigin(request)) return apiError("INVALID_ORIGIN", 403);
  return (await requestOwner(request)) ?? denied();
}

export async function parseBody<T extends z.ZodType>(request: Request, schema: T): Promise<z.output<T> | Response> {
  const raw = await request.json().catch(() => null);
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return apiError("INVALID_INPUT", 400, z.treeifyError(parsed.error));
  return parsed.data;
}
