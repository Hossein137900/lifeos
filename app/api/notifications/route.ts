import { getDb } from "@/src/core/db/client";
import { requestOwner } from "@/src/core/auth/session";
import { denied, privateJson } from "@/src/core/auth/http";

export async function GET(request: Request) {
  const ownerId = await requestOwner(request);
  if (!ownerId) return denied();
  const items = await getDb().collection("notifications")
    .find({ ownerId }).sort({ createdAt: -1, _id: -1 }).limit(20).toArray();
  return privateJson({ items: items.map((item) => ({
    id: item._id.toHexString(), title: item.title, message: item.message,
    createdAt: item.createdAt.toISOString(), read: Boolean(item.readAt),
  })) });
}
