import { Db } from "mongodb";
import { getDb } from "./client";

export async function ensureIndexes(db: Db = getDb()): Promise<void> {
  // Auth's Mongo adapter also creates these. Explicit setup makes readiness
  // deterministic before a public sign-up request is accepted.
  await db.collection("user").createIndex({ email: 1 }, { unique: true, name: "user_email_uidx" });
  await db.collection("session").createIndex({ token: 1 }, { unique: true, name: "session_token_uidx" });
  await db.collection("goals").createIndexes([
    { key: { ownerId: 1, updatedAt: -1, _id: -1 }, name: "goal_owner_updated" },
    { key: { ownerId: 1, titleNormalized: "text" }, name: "goal_owner_text", weights: { titleNormalized: 4 } },
  ]);
  await db.collection("tasks").createIndexes([
    { key: { ownerId: 1, status: 1, dueAt: 1 }, name: "task_owner_status_due" },
    { key: { ownerId: 1, goalId: 1 }, name: "task_owner_goal" },
    { key: { ownerId: 1, titleNormalized: "text" }, name: "task_owner_text", weights: { titleNormalized: 4 } },
  ]);
  await db.collection("userPreferences").createIndex({ ownerId: 1 }, { unique: true, name: "preferences_owner_unique" });
  await db.collection("themes").createIndex({ ownerId: 1, _id: 1 }, { name: "theme_owner_id" });
  await db.collection("outboxEvents").createIndex({ ownerId: 1, eventId: 1 }, { unique: true, name: "event_owner_unique" });
  await db.collection("jobs").createIndexes([
    { key: { status: 1, runAt: 1, leaseUntil: 1 }, name: "job_claim" },
    { key: { ownerId: 1, eventId: 1 }, unique: true, name: "job_event_unique" },
  ]);
  await db.collection("notifications").createIndexes([
    { key: { ownerId: 1, eventId: 1 }, unique: true, name: "notification_event_unique" },
    { key: { ownerId: 1, createdAt: -1, _id: -1 }, name: "notification_owner_created" },
  ]);
  await db.collection("mutationReceipts").createIndex({ ownerId: 1, operationId: 1 }, { unique: true, name: "receipt_owner_operation" });
  await db.collection("syncChanges").createIndex({ ownerId: 1, updatedAt: 1, _id: 1 }, { name: "sync_owner_updated" });
  await db.collection("entityLinks").createIndex(
    { ownerId: 1, sourceType: 1, sourceId: 1, targetType: 1, targetId: 1, relationType: 1 },
    { unique: true, name: "link_owner_relation_unique" },
  );
  await db.collection("habitEntries").createIndex(
    { ownerId: 1, habitId: 1, occurrenceDate: 1 },
    { unique: true, name: "habit_owner_occurrence_unique" },
  );
  await db.collection("goalProgress").createIndex(
    { ownerId: 1, sourceRef: 1 },
    { unique: true, partialFilterExpression: { sourceRef: { $type: "string" } }, name: "progress_owner_source_unique" },
  );
  await db.collection("automationEffects").createIndex(
    { ownerId: 1, eventId: 1, ruleVersion: 1, actionId: 1 },
    { unique: true, name: "effect_owner_action_unique" },
  );
  await db.collection("financialTransactions").createIndex({ ownerId: 1, occurredAt: -1, _id: -1 }, { name: "finance_owner_occurred" });
}

export async function authIndexesReady(db: Db = getDb()): Promise<boolean> {
  try {
    const [users, sessions] = await Promise.all([
      db.collection("user").listIndexes().toArray(), db.collection("session").listIndexes().toArray(),
    ]);
    return users.some((index) => index.unique === true && index.key.email === 1)
      && sessions.some((index) => index.unique === true && index.key.token === 1);
  } catch {
    return false;
  }
}
