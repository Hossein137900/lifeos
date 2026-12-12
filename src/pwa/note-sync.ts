"use client";

import { newOperationId } from "@/src/core/ids/operation-id";
import { offlineDb, type CachedNote, type OfflineMutation } from "./offline-db";

type NoteInput = Pick<CachedNote, "title" | "body" | "journalDate" | "tags">;
type SyncResult = { operationId: string; status: "synced" | "conflict" | "failed";
  value?: CachedNote & { deleted?: boolean }; remote?: Record<string, unknown> | null };
const running = new Map<string, Promise<void>>();
const notify = () => { if (typeof window !== "undefined") window.dispatchEvent(new Event("lifeos-offline-sync")); };

export async function cacheNote(ownerId: string, note: Omit<CachedNote, "ownerId" | "updatedAt">): Promise<void> {
  const db = offlineDb(ownerId);
  try { await db.notes.put({ ...note, ownerId, updatedAt: Date.now() }); }
  finally { db.close(); }
}

export async function queuedNotes(ownerId: string): Promise<OfflineMutation[]> {
  const db = offlineDb(ownerId);
  try { return (await db.mutations.orderBy("createdAt").toArray())
    .filter((item) => item.ownerId === ownerId && item.entityType === "note" && item.status !== "synced"); }
  finally { db.close(); }
}

export async function queueNoteChange(ownerId: string, entityId: string, expectedVersion: number,
  action: "update" | "delete", payload: NoteInput | Record<string, never>): Promise<OfflineMutation> {
  const db = offlineDb(ownerId);
  try {
    const item: OfflineMutation = { ownerId, entityType: "note", entityId, expectedVersion,
      action, payload, operationId: newOperationId(), status: "local", createdAt: Date.now() };
    await db.transaction("rw", db.mutations, async () => {
      // A newer full draft supersedes only unsent drafts. In-flight operations keep their receipt ID.
      const local = await db.mutations.where("entityId").equals(entityId).filter((entry) =>
        entry.ownerId === ownerId && entry.entityType === "note" && entry.status === "local").toArray();
      await db.mutations.bulkDelete(local.map((entry) => entry.operationId));
      await db.mutations.put(item);
    });
    notify();
    return item;
  } finally { db.close(); }
}

async function performSync(ownerId: string): Promise<void> {
  const db = offlineDb(ownerId);
  try {
    const items = (await db.mutations.orderBy("createdAt").toArray())
      .filter((item) => item.ownerId === ownerId && item.entityType === "note" &&
        ["local", "pending", "failed", "conflict"].includes(item.status));
    const versions = new Map<string, number>();
    const blocked = new Set<string>();
    for (const item of items) {
      if (item.status === "conflict") { blocked.add(item.entityId); continue; }
      if (blocked.has(item.entityId)) continue;
      if (item.status === "local" && versions.has(item.entityId)) {
        item.expectedVersion = versions.get(item.entityId)!;
      }
      await db.mutations.put({ ...item, status: "pending" });
      let response: Response;
      try {
        response = await fetch("/api/sync/notes", { method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ operations: [{ operationId: item.operationId, entityId: item.entityId,
            action: item.action || "update", expectedVersion: item.expectedVersion, payload: item.payload }] }) });
      } catch { notify(); break; }
      if (response.status === 401) { notify(); break; }
      if (!response.ok) {
        await db.mutations.update(item.operationId, { status: "failed", errorCode: `HTTP_${response.status}` });
        notify(); blocked.add(item.entityId); continue;
      }
      const data = await response.json() as { results: SyncResult[] };
      const result = data.results?.[0];
      if (!result || result.operationId !== item.operationId || result.status === "failed") {
        await db.mutations.update(item.operationId, { status: "failed", errorCode: "SYNC_FAILED" });
        notify(); blocked.add(item.entityId); continue;
      }
      if (result.status === "conflict") {
        await db.mutations.update(item.operationId, { status: "conflict", remote: result.remote || null });
        notify(); blocked.add(item.entityId); continue;
      }
      await db.mutations.delete(item.operationId);
      if (item.action === "delete") {
        const cached = await db.notes.get(item.entityId);
        if (cached) await db.notes.put({ ...cached, deleted: true, updatedAt: Date.now() });
      } else if (result.value) {
        versions.set(item.entityId, result.value.version);
        await db.notes.put({ ...result.value, ownerId, updatedAt: Date.now() });
      }
      notify();
    }
  } finally { db.close(); }
}

export function syncNotes(ownerId: string): Promise<void> {
  const existing = running.get(ownerId);
  if (existing) return existing;
  const task = performSync(ownerId).finally(() => running.delete(ownerId));
  running.set(ownerId, task);
  return task;
}

export async function discardQueuedNote(ownerId: string, entityId: string): Promise<void> {
  const db = offlineDb(ownerId);
  try { await db.mutations.where("entityId").equals(entityId).filter((item) =>
    item.ownerId === ownerId && item.entityType === "note").delete(); }
  finally { db.close(); notify(); }
}

export async function retryQueuedNote(ownerId: string, operationId: string): Promise<void> {
  const db = offlineDb(ownerId);
  try { await db.mutations.update(operationId, { status: "local", errorCode: undefined }); }
  finally { db.close(); notify(); }
  await syncNotes(ownerId);
}

export async function copyQueuedNote(ownerId: string, entityId: string): Promise<string> {
  const items = (await queuedNotes(ownerId)).filter((item) => item.entityId === entityId);
  const latest = items.at(-1);
  if (!latest || latest.action === "delete") throw new Error("NO_NOTE_DRAFT");
  const payload = latest.payload as NoteInput;
  const response = await fetch("/api/notes", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...payload, title: `${payload.title} (copy)`, operationId: newOperationId() }) });
  if (!response.ok) throw new Error("COPY_FAILED");
  const created = await response.json() as { id: string };
  await discardQueuedNote(ownerId, entityId);
  return created.id;
}
