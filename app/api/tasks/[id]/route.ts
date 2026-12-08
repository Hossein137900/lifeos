import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/src/core/db/client";
import { requestOwner } from "@/src/core/auth/session";
import { denied, privateJson, sameOrigin } from "@/src/core/auth/http";
import { taskCollection, taskDto } from "@/src/modules/goals/repository";

const updateSchema = z.object({ status: z.enum(["open", "done"]), expectedVersion: z.number().int().positive() });

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(request)) return privateJson({ error: "INVALID_ORIGIN" }, { status: 403 });
  const ownerId = await requestOwner(request);
  if (!ownerId) return denied();
  const { id } = await params;
  if (!ObjectId.isValid(id)) return privateJson({ error: "NOT_FOUND" }, { status: 404 });
  const parsed = updateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return privateJson({ error: "INVALID_INPUT" }, { status: 400 });
  const task = await taskCollection(getDb()).findOneAndUpdate(
    { _id: new ObjectId(id), ownerId, version: parsed.data.expectedVersion, deletedAt: { $exists: false } },
    { $set: { status: parsed.data.status, updatedAt: new Date() }, $inc: { version: 1 } },
    { returnDocument: "after" },
  );
  if (!task) return privateJson({ error: "NOT_FOUND_OR_CONFLICT" }, { status: 409 });
  return privateJson(taskDto(task));
}
