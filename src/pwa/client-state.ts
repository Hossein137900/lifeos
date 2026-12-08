"use client";

export async function clearPrivateClientState(): Promise<void> {
  if (typeof window === "undefined") return;
  if ("databases" in indexedDB) {
    for (const key of await indexedDB.databases()) {
      if (key.name?.startsWith("lifeos-")) indexedDB.deleteDatabase(key.name);
    }
  }
  if ("caches" in window) {
    for (const key of await caches.keys()) {
      if (key.startsWith("lifeos-")) await caches.delete(key);
    }
  }
}
