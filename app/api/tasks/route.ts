import { getDb } from "@/src/core/db/client";
import { requestOwner } from "@/src/core/auth/session";
import { denied, privateJson } from "@/src/core/auth/http";
import { listOpenTasks, taskDto } from "@/src/modules/goals/repository";

export async function GET(request: Request) {
  const ownerId = await requestOwner(request);
  if (!ownerId) return denied();
  const tasks = await listOpenTasks(getDb(), ownerId);
  return privateJson({ items: tasks.map(taskDto) });
}
