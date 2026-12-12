"use client";

import Dexie from "dexie";
import { offlineDb } from "./offline-db";

export async function pendingOfflineCount(ownerId: string): Promise<number> {
  if (typeof window === "undefined") return 0;
  const db = offlineDb(ownerId);
  try { return await db.mutations.where("status").anyOf("local", "pending", "conflict", "failed").count(); }
  finally { db.close(); }
}

export async function clearPrivateClientState(ownerId: string, preserveUnsent = true): Promise<void> {
  if (typeof window === "undefined") return;
  const pending = preserveUnsent ? await pendingOfflineCount(ownerId) : 0;
  if (!pending) await Dexie.delete(`lifeos-${ownerId}`);
  if ("caches" in window) {
    for (const key of await caches.keys()) {
      if (key.startsWith("lifeos-private-")) await caches.delete(key);
    }
  }
}
