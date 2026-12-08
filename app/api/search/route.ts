import { getDb } from "@/src/core/db/client";
import { requestOwner } from "@/src/core/auth/session";
import { denied, privateJson } from "@/src/core/auth/http";
import { normalizeSearch } from "@/src/core/search/normalize";
import { goalCollection, goalDto, taskCollection, taskDto } from "@/src/modules/goals/repository";

export async function GET(request: Request) {
  const ownerId = await requestOwner(request);
  if (!ownerId) return denied();
  const query = normalizeSearch(new URL(request.url).searchParams.get("q") || "").slice(0, 100);
  if (query.length < 2) return privateJson({ goals: [], tasks: [] });
  const db = getDb();
  const [goals, tasks] = await Promise.all([
    goalCollection(db).find({ ownerId, $text: { $search: query }, deletedAt: { $exists: false } }).limit(20).toArray(),
    taskCollection(db).find({ ownerId, $text: { $search: query }, deletedAt: { $exists: false } }).limit(20).toArray(),
  ]);
  return privateJson({ goals: goals.map(goalDto), tasks: tasks.map(taskDto) });
}
