import { ObjectId } from "mongodb";
import { getDb, getMongoClient } from "@/src/core/db/client";
import { type Job, type OutboxEvent } from "@/src/core/events/types";
import { goalCollection, taskCollection } from "@/src/modules/goals/repository";

type Notification = {
  _id: ObjectId; ownerId: string; eventId: string; kind: "goal.created";
  goalId: ObjectId; title: string; message: string; readAt: Date | null;
  createdAt: Date; updatedAt: Date; version: number; schemaVersion: number;
};

export async function processOneJob(now = new Date()): Promise<boolean> {
  const db = getDb();
  const client = getMongoClient();
  const jobs = db.collection<Job>("jobs");
  const job = await jobs.findOneAndUpdate(
    { $or: [{ status: { $in: ["queued", "retry"] }, runAt: { $lte: now } }, { status: "leased", leaseUntil: { $lte: now } }] },
    { $set: { status: "leased", leaseUntil: new Date(now.getTime() + 30000), updatedAt: now }, $inc: { attempts: 1, version: 1 } },
    { sort: { runAt: 1 }, returnDocument: "after" },
  );
  if (!job) return false;
  const session = client.startSession();
  try {
    await session.withTransaction(async () => {
      const current = await jobs.findOne({ _id: job._id, status: "leased" }, { session });
      if (!current) return;
      const user = await db.collection<{ _id: ObjectId | string; deletedAt?: Date }>("user").findOne({
        _id: { $in: ObjectId.isValid(job.ownerId) ? [job.ownerId, new ObjectId(job.ownerId)] : [job.ownerId] },
        deletedAt: { $exists: false } }, { session });
      const event = await db.collection<OutboxEvent>("outboxEvents").findOne({ ownerId: job.ownerId, eventId: job.eventId }, { session });
      if (!user || !event) {
        await jobs.updateOne({ _id: job._id }, { $set: { status: "dead", leaseUntil: null, lastErrorCode: "OWNER_OR_EVENT_MISSING", updatedAt: new Date() }, $inc: { version: 1 } }, { session });
        return;
      }
      const goal = await goalCollection(db).findOne({ _id: event.entityRef.id, ownerId: job.ownerId, deletedAt: { $exists: false } }, { session });
      const task = await taskCollection(db).findOne({ _id: new ObjectId(event.payload.taskId), ownerId: job.ownerId, goalId: event.entityRef.id, deletedAt: { $exists: false } }, { session });
      if (!goal || !task) {
        await jobs.updateOne({ _id: job._id }, { $set: { status: "dead", leaseUntil: null, lastErrorCode: "ENTITY_MISSING", updatedAt: new Date() }, $inc: { version: 1 } }, { session });
        return;
      }
      const notification: Notification = {
        _id: new ObjectId(), ownerId: job.ownerId, eventId: event.eventId,
        kind: "goal.created", goalId: goal._id, title: goal.title,
        message: task.title, readAt: null, createdAt: new Date(), updatedAt: new Date(), version: 1, schemaVersion: 1,
      };
      await db.collection<Notification>("notifications").updateOne(
        { ownerId: job.ownerId, eventId: event.eventId }, { $setOnInsert: notification }, { upsert: true, session },
      );
      await db.collection("automationEffects").updateOne(
        { ownerId: job.ownerId, eventId: event.eventId, ruleVersion: 1, actionId: "goal-notification" },
        { $setOnInsert: { _id: new ObjectId(), ownerId: job.ownerId, eventId: event.eventId,
          ruleVersion: 1, actionId: "goal-notification", receipt: notification._id.toHexString(),
          createdAt: new Date(), updatedAt: new Date(), version: 1, schemaVersion: 1 } },
        { upsert: true, session },
      );
      await jobs.updateOne({ _id: job._id, status: "leased" }, { $set: { status: "done", leaseUntil: null, updatedAt: new Date() }, $inc: { version: 1 } }, { session });
    });
    return true;
  } catch {
    const attempts = job.attempts;
    const dead = attempts >= job.maxAttempts;
    await jobs.updateOne(
      { _id: job._id, status: "leased" },
      { $set: { status: dead ? "dead" : "retry", leaseUntil: null,
        runAt: new Date(Date.now() + Math.min(60000, 1000 * 2 ** attempts)),
        lastErrorCode: "PROCESSING_FAILED", updatedAt: new Date() }, $inc: { version: 1 } },
    );
    return true;
  } finally {
    await session.endSession();
  }
}
