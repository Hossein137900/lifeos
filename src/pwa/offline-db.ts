"use client";

import Dexie, { type EntityTable } from "dexie";

export type OfflineMutation = {
  operationId: string; ownerId: string; entityType: "task" | "note" | "habitEntry" | "bookmark";
  action?: "update" | "delete";
  entityId: string; expectedVersion: number; payload: Record<string, unknown>;
  status: "local" | "pending" | "synced" | "conflict" | "failed";
  createdAt: number; remote?: Record<string, unknown> | null; errorCode?: string;
};
export type CachedNote = { id: string; ownerId: string; title: string; body: string;
  journalDate: string | null; tags: string[]; version: number; updatedAt: number; deleted?: boolean };

export function offlineDb(ownerId: string) {
  // Each account has a separate IndexedDB name; never use this to authorize a server write.
  const db = new Dexie(`lifeos-${ownerId}`) as Dexie & { mutations: EntityTable<OfflineMutation, "operationId">;
    notes: EntityTable<CachedNote, "id"> };
  db.version(1).stores({ mutations: "operationId, ownerId, entityType, status, createdAt" });
  db.version(2).stores({ mutations: "operationId, ownerId, entityType, entityId, status, createdAt",
    notes: "id, ownerId, updatedAt" });
  return db;
}
