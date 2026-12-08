"use client";

import Dexie, { type EntityTable } from "dexie";

export type OfflineMutation = {
  operationId: string; ownerId: string; entityType: "task" | "note" | "habitEntry" | "bookmark";
  entityId: string; expectedVersion: number; payload: Record<string, unknown>;
  status: "local" | "pending" | "synced" | "conflict" | "failed";
  createdAt: number;
};

export function offlineDb(ownerId: string) {
  // Each account has a separate IndexedDB name; never use this to authorize a server write.
  const db = new Dexie(`lifeos-${ownerId}`) as Dexie & { mutations: EntityTable<OfflineMutation, "operationId"> };
  db.version(1).stores({ mutations: "operationId, ownerId, entityType, status, createdAt" });
  return db;
}
