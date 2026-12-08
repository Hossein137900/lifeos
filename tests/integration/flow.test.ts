import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { ObjectId } from "mongodb";

let replica: MongoMemoryReplSet;

beforeAll(async () => {
  replica = await MongoMemoryReplSet.create({ replSet: { count: 1, name: "rs0", storageEngine: "wiredTiger" } });
  process.env.MONGODB_URI = replica.getUri();
  process.env.MONGODB_DB = "lifeos_test";
}, 120000);

afterAll(async () => {
  const { getMongoClient } = await import("../../src/core/db/client");
  await getMongoClient().close();
  if (replica) await replica.stop();
});

describe("transactional goal to notification flow", () => {
  it("atomically creates a goal, task, event and job; worker is idempotent and owner scoped", async () => {
    const [{ getDb }, { ensureIndexes }, { createGoalWithTask }, { processOneJob }] = await Promise.all([
      import("../../src/core/db/client"), import("../../src/core/db/indexes"),
      import("../../src/modules/goals/service"), import("../../src/core/jobs/worker"),
    ]);
    const db = getDb();
    await ensureIndexes(db);
    await db.collection<{ _id: string; name: string; email: string; emailVerified: boolean }>("user").insertMany([
      { _id: "owner-a", name: "A", email: "a@example.test", emailVerified: true },
      { _id: "owner-b", name: "B", email: "b@example.test", emailVerified: true },
    ]);
    const operationId = crypto.randomUUID();
    const created = await createGoalWithTask("owner-a", { title: "Learn Persian", description: "Daily practice", taskTitle: "Read one page", operationId });
    const replay = await createGoalWithTask("owner-a", { title: "Learn Persian", description: "Daily practice", taskTitle: "Read one page", operationId });
    expect(replay.replayed).toBe(true);
    expect(replay.goalId).toBe(created.goalId);
    expect(await db.collection("goals").countDocuments({ ownerId: "owner-a" })).toBe(1);
    expect(await db.collection("outboxEvents").countDocuments({ ownerId: "owner-a" })).toBe(1);
    expect(await db.collection("jobs").countDocuments({ ownerId: "owner-a" })).toBe(1);
    expect(await processOneJob()).toBe(true);
    expect(await processOneJob()).toBe(false);
    expect(await db.collection("notifications").countDocuments({ ownerId: "owner-a" })).toBe(1);
    expect(await db.collection("automationEffects").countDocuments({ ownerId: "owner-a" })).toBe(1);
    expect(await db.collection("notifications").countDocuments({ ownerId: "owner-b" })).toBe(0);
    expect(await db.collection("goals").findOne({ _id: new ObjectId(created.goalId), ownerId: "owner-b" })).toBeNull();
  }, 120000);

  it("does not process a job after the owner has been deleted", async () => {
    const [{ getDb }, { createGoalWithTask }, { processOneJob }] = await Promise.all([
      import("../../src/core/db/client"), import("../../src/modules/goals/service"), import("../../src/core/jobs/worker"),
    ]);
    const db = getDb();
    await db.collection<{ _id: string }>("user").insertOne({ _id: "deleted-owner" });
    const created = await createGoalWithTask("deleted-owner", {
      title: "Temporary goal", description: "", taskTitle: "Temporary task", operationId: crypto.randomUUID(),
    });
    await db.collection<{ _id: string }>("user").deleteOne({ _id: "deleted-owner" });
    expect(await processOneJob()).toBe(true);
    expect(await db.collection("notifications").countDocuments({ ownerId: "deleted-owner" })).toBe(0);
    expect(await db.collection("jobs").findOne({ ownerId: "deleted-owner" })).toMatchObject({ status: "dead", lastErrorCode: "OWNER_OR_EVENT_MISSING" });
    expect(created.goalId).toBeTruthy();
  }, 120000);
});
