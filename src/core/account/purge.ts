import { ObjectId } from "mongodb";
import { getDb } from "@/src/core/db/client";
import { storageAdapter } from "@/src/core/storage/adapter";

type PurgeJob = { _id: ObjectId; ownerId: string; status: "pending" | "queued" | "leased";
  stage: "files" | "collections"; position: number; nextAt: Date; leaseUntil: Date | null;
  attempts: number; lastErrorCode: string | null; createdAt: Date; updatedAt: Date };
const jobs = () => getDb().collection<PurgeJob>("accountPurgeJobs");
const ownedCollections = [
  "goals", "tasks", "projects", "entityLinks", "notes", "bookmarks", "inboxItems",
  "habits", "habitEntries", "routines", "routineEntries", "focusSessions", "taskRecurrences",
  "calendarEvents", "recurrenceSeries", "occurrences", "reminders", "notifications",
  "notificationPreferences", "pushSubscriptions", "pushDeliveries", "automationRules", "automationEvents",
  "automationRuns", "automationEffects", "automationRateBuckets", "outboxEvents", "jobs", "mutationReceipts", "operationReceipts",
  "goalProgress", "financialAccounts", "financialTransactions", "budgets", "obligations",
  "paymentOccurrences", "payments", "paymentCorrections", "trades", "tradeCorrections",
  "instruments", "holdings", "marketWatchlists", "priceAlerts",
  "savedLocations", "weatherPreferences", "books", "annotations", "readingSessions",
  "readingSessionCorrections", "audioTracks", "playlists",
  "playbackProgress", "shoppingLists", "shoppingItems", "shoppingCorrections", "customCollections", "customRecords",
  "apiWidgets", "themes", "modes", "modeSchedules", "dashboardLayouts", "userPreferences", "fileQuota", "syncChanges",
  "accountRestoreLocks", "metadataFetches",
] as const;

export async function enqueueAccountPurge(ownerId: string) {
  const now = new Date();
  await jobs().updateOne({ ownerId }, { $setOnInsert: { _id: new ObjectId(), ownerId,
    status: "pending", stage: "files", position: 0, nextAt: now, leaseUntil: null,
    attempts: 0, lastErrorCode: null, createdAt: now, updatedAt: now } }, { upsert: true });
}
export async function activateAccountPurge(ownerId: string) {
  await jobs().updateOne({ ownerId }, { $set: { status: "queued", nextAt: new Date(), updatedAt: new Date() } });
}
function ownerKeys(ownerId: string) {
  return ObjectId.isValid(ownerId) ? [ownerId, new ObjectId(ownerId)] : [ownerId];
}
export async function processOneAccountPurge(now = new Date()): Promise<boolean> {
  const job = await jobs().findOneAndUpdate({ $or: [
    { status: { $in: ["pending", "queued"] }, nextAt: { $lte: now } },
    { status: "leased", leaseUntil: { $lte: now } },
  ] }, { $set: { status: "leased", leaseUntil: new Date(now.getTime() + 30000), updatedAt: now },
    $inc: { attempts: 1 } }, { sort: { nextAt: 1 }, returnDocument: "after" });
  if (!job) return false;
  try {
    // A prepared job must never purge a user while Better Auth still has the account.
    const user = await getDb().collection<{ _id: ObjectId | string }>("user")
      .findOne({ _id: { $in: ownerKeys(job.ownerId) } });
    if (user) {
      await jobs().updateOne({ _id: job._id, status: "leased" }, { $set: {
        status: "pending", nextAt: new Date(Date.now() + 60000), leaseUntil: null, updatedAt: new Date() } });
      return true;
    }
    if (job.stage === "files") {
      const file = await getDb().collection<{ _id: ObjectId; ownerId: string; storageKey: string }>("fileAssets")
        .findOne({ ownerId: job.ownerId });
      if (file) {
        try { await storageAdapter().delete(job.ownerId, file.storageKey); }
        catch (error) { if ((error as { code?: string }).code !== "ENOENT" &&
          (error as { name?: string }).name !== "NoSuchKey") throw error; }
        await getDb().collection("fileAssets").deleteOne({ _id: file._id, ownerId: job.ownerId });
      } else {
        await jobs().updateOne({ _id: job._id, status: "leased" }, { $set: { stage: "collections",
          position: 0, updatedAt: new Date() } });
      }
    } else if (job.position < ownedCollections.length) {
      await getDb().collection(ownedCollections[job.position]).deleteMany({ ownerId: job.ownerId });
      await jobs().updateOne({ _id: job._id, status: "leased" }, { $set: { position: job.position + 1,
        updatedAt: new Date() } });
    } else {
      await getDb().collection("account").deleteMany({ userId: job.ownerId });
      await getDb().collection("session").deleteMany({ userId: job.ownerId });
      await jobs().deleteOne({ _id: job._id, ownerId: job.ownerId });
      return true;
    }
    await jobs().updateOne({ _id: job._id, status: "leased" }, { $set: { status: "queued",
      nextAt: new Date(), leaseUntil: null, attempts: 0, lastErrorCode: null, updatedAt: new Date() } });
  } catch {
    await jobs().updateOne({ _id: job._id, status: "leased" }, { $set: { status: "queued",
      nextAt: new Date(Date.now() + Math.min(300000, 1000 * 2 ** Math.min(job.attempts, 8))),
      leaseUntil: null, lastErrorCode: "PURGE_STEP_FAILED", updatedAt: new Date() } });
  }
  return true;
}
