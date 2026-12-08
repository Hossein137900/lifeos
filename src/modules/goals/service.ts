import { ObjectId } from "mongodb";
import { getDb, getMongoClient } from "@/src/core/db/client";
import { type Job, type OutboxEvent } from "@/src/core/events/types";
import { createGoalSchema, type CreateGoalInput } from "./schema";
import { insertGoalAndTask } from "./repository";

type Receipt = { _id: ObjectId; ownerId: string; operationId: string; goalId: ObjectId; taskId: ObjectId; createdAt: Date; updatedAt: Date; version: number; schemaVersion: number };

export async function createGoalWithTask(ownerId: string, raw: CreateGoalInput) {
  const input = createGoalSchema.parse(raw);
  const db = getDb();
  const client = getMongoClient();
  const receipts = db.collection<Receipt>("mutationReceipts");
  const existing = await receipts.findOne({ ownerId, operationId: input.operationId });
  if (existing) return { goalId: existing.goalId.toHexString(), taskId: existing.taskId.toHexString(), replayed: true };

  const session = client.startSession();
  let result: { goalId: string; taskId: string; replayed: boolean } | null = null;
  try {
    await session.withTransaction(async () => {
      const previous = await receipts.findOne({ ownerId, operationId: input.operationId }, { session });
      if (previous) {
        result = { goalId: previous.goalId.toHexString(), taskId: previous.taskId.toHexString(), replayed: true };
        return;
      }
      const now = new Date();
      const { goal, task } = await insertGoalAndTask(db, ownerId, input.title, input.description, input.taskTitle, session, now);
      const eventId = crypto.randomUUID();
      const event: OutboxEvent = {
        _id: new ObjectId(), eventId, ownerId, type: "goal.created",
        entityRef: { type: "goal", id: goal._id }, entityVersion: goal.version,
        occurredAt: now, correlationId: input.operationId, causationId: null,
        payload: { goalId: goal._id.toHexString(), taskId: task._id.toHexString() }, schemaVersion: 1,
        version: 1, createdAt: now, updatedAt: now,
      };
      const job: Job = {
        _id: new ObjectId(), ownerId, eventId, status: "queued", runAt: now,
        leaseUntil: null, attempts: 0, maxAttempts: 5, lastErrorCode: null,
        createdAt: now, updatedAt: now, version: 1, schemaVersion: 1,
      };
      await db.collection<OutboxEvent>("outboxEvents").insertOne(event, { session });
      await db.collection<Job>("jobs").insertOne(job, { session });
      await receipts.insertOne({ _id: new ObjectId(), ownerId, operationId: input.operationId,
        goalId: goal._id, taskId: task._id, createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 }, { session });
      result = { goalId: goal._id.toHexString(), taskId: task._id.toHexString(), replayed: false };
    });
    if (!result) throw new Error("Transaction did not produce a result");
    return result;
  } catch (error) {
    // A concurrent request may win the unique operationId index.
    const previous = await receipts.findOne({ ownerId, operationId: input.operationId });
    if (previous) return { goalId: previous.goalId.toHexString(), taskId: previous.taskId.toHexString(), replayed: true };
    throw error;
  } finally {
    await session.endSession();
  }
}
