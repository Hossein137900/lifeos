import { getDb } from "@/src/core/db/client";
import { requestOwner } from "@/src/core/auth/session";
import { denied, privateJson } from "@/src/core/auth/http";

export async function GET(request: Request) {
  const ownerId = await requestOwner(request);
  if (!ownerId) return denied();
  const jobs = await getDb().collection("jobs").find({ ownerId, status: "dead" })
    .sort({ updatedAt: -1, _id: -1 }).limit(50).toArray();
  return privateJson({ items: jobs.map((job) => ({
    id: job._id.toHexString(), eventId: job.eventId, attempts: job.attempts,
    errorCode: job.lastErrorCode, updatedAt: job.updatedAt.toISOString(),
  })) });
}
