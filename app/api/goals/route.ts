import { z } from "zod";
import { getDb } from "@/src/core/db/client";
import { requestOwner } from "@/src/core/auth/session";
import { denied, privateJson, sameOrigin } from "@/src/core/auth/http";
import { createGoalSchema } from "@/src/modules/goals/schema";
import { createGoalWithTask } from "@/src/modules/goals/service";
import { goalDto, listGoals } from "@/src/modules/goals/repository";

export async function GET(request: Request) {
  const ownerId = await requestOwner(request);
  if (!ownerId) return denied();
  const size = Number(new URL(request.url).searchParams.get("limit") || 20);
  const goals = await listGoals(getDb(), ownerId, Number.isFinite(size) ? size : 20);
  return privateJson({ items: goals.map(goalDto) });
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return privateJson({ error: "INVALID_ORIGIN" }, { status: 403 });
  const ownerId = await requestOwner(request);
  if (!ownerId) return denied();
  const parsed = createGoalSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return privateJson({ error: "INVALID_INPUT" }, { status: 400 });
  try {
    const result = await createGoalWithTask(ownerId, parsed.data);
    return privateJson(result, { status: result.replayed ? 200 : 201 });
  } catch (error) {
    if (error instanceof z.ZodError) return privateJson({ error: "INVALID_INPUT" }, { status: 400 });
    return privateJson({ error: "GOAL_CREATE_FAILED" }, { status: 503 });
  }
}
