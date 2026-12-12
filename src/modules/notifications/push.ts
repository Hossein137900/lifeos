import { ObjectId } from "mongodb";
import * as webpush from "web-push";
import { z } from "zod";
import { getDb } from "@/src/core/db/client";
import { getPreferences } from "@/src/design/preferences";
import { dateMinusDays, localDate } from "@/src/core/time/local-date";
import { resolveLocalDateTime } from "@/src/core/time/recurrence";
import { notificationCollection, notificationPreferences, type NotificationDocument } from "./service";
import { activeMode } from "@/src/modules/modes/service";

type Subscription = { _id: ObjectId; ownerId: string; endpoint: string; p256dh: string; auth: string;
  createdAt: Date; updatedAt: Date; schemaVersion: number };
type Delivery = { _id: ObjectId; ownerId: string; notificationId: ObjectId; subscriptionId: ObjectId;
  status: "queued" | "leased" | "done" | "dead"; runAt: Date; leaseUntil: Date | null;
  deferredByMode?: boolean;
  attempts: number; lastErrorCode: string | null; createdAt: Date; updatedAt: Date; schemaVersion: number };
const subscriptions = () => getDb().collection<Subscription>("pushSubscriptions");
const deliveries = () => getDb().collection<Delivery>("pushDeliveries");
function category(kind: string): "reminders" | "goals" | "finance" | "market" | "automation" {
  if (kind === "reminder") return "reminders";
  if (kind.startsWith("goal.")) return "goals";
  if (kind.startsWith("market.")) return "market";
  if (kind === "automation") return "automation";
  return "finance";
}
const key = z.string().regex(/^[A-Za-z0-9_-]+$/).min(8).max(512);
export function approvedPushEndpoint(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && (url.port === "" || url.port === "443") &&
      (url.hostname === "fcm.googleapis.com" || url.hostname === "updates.push.services.mozilla.com" ||
        url.hostname === "web.push.apple.com" || /^wns[0-9a-z-]*\.notify\.windows\.com$/.test(url.hostname));
  } catch { return false; }
}
export const subscriptionSchema = z.object({ endpoint: z.url().max(2048).refine(approvedPushEndpoint),
  keys: z.object({ p256dh: key, auth: key }) });
export const unsubscribeSchema = z.object({ endpoint: z.url().max(2048) });

function vapidConfig() {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;
  if (!publicKey || !privateKey || !subject || !/^mailto:|^https:\/\//.test(subject)) return null;
  try { webpush.setVapidDetails(subject, publicKey, privateKey); return { publicKey }; }
  catch { return null; }
}

export function pushConfig() {
  const config = vapidConfig();
  return { available: Boolean(config), publicKey: config?.publicKey ?? null };
}

export async function registerPushSubscription(ownerId: string, raw: unknown) {
  if (!vapidConfig()) throw new Error("PUSH_NOT_CONFIGURED");
  const input = subscriptionSchema.parse(raw);
  const now = new Date();
  // A browser endpoint cannot belong to two signed-in accounts at once.
  await subscriptions().deleteMany({ endpoint: input.endpoint, ownerId: { $ne: ownerId } });
  await subscriptions().updateOne({ ownerId, endpoint: input.endpoint },
    { $set: { p256dh: input.keys.p256dh, auth: input.keys.auth, updatedAt: now },
      $setOnInsert: { _id: new ObjectId(), ownerId, endpoint: input.endpoint, createdAt: now, schemaVersion: 1 } },
    { upsert: true });
  return { subscribed: true };
}

export async function removePushSubscription(ownerId: string, raw: unknown) {
  const input = unsubscribeSchema.parse(raw);
  const result = await subscriptions().deleteOne({ ownerId, endpoint: input.endpoint });
  return { subscribed: false, removed: result.deletedCount > 0 };
}

export function quietReleaseAt(now: Date, quietStart: string | null, quietEnd: string | null, timezone: string): Date | null {
  if (!quietStart || !quietEnd || quietStart === quietEnd) return null;
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: timezone, hour: "2-digit", minute: "2-digit",
    hourCycle: "h23" }).formatToParts(now).map((part) => [part.type, part.value]));
  const time = `${parts.hour}:${parts.minute}`;
  const active = quietStart < quietEnd ? time >= quietStart && time < quietEnd : time >= quietStart || time < quietEnd;
  if (!active) return null;
  const today = localDate(now, timezone);
  const endDate = quietStart < quietEnd || time < quietEnd ? today : dateMinusDays(today, -1);
  return resolveLocalDateTime(endDate, quietEnd, timezone).instant;
}

export async function queueOnePushNotification(now = new Date()): Promise<boolean> {
  const item = await notificationCollection().findOne({ pushQueuedAt: { $exists: false } }, { sort: { createdAt: 1 } });
  if (!item) return false;
  if (vapidConfig()) {
    const prefs = await notificationPreferences(item.ownerId);
    if (prefs.pushEnabled && prefs.channels[category(item.kind)]) {
      const timezone = (await getPreferences(item.ownerId)).timezone;
      const quietUntil = quietReleaseAt(now, prefs.quietStart, prefs.quietEnd, timezone);
      const deferredByMode = (await activeMode(item.ownerId)).notificationPolicy === "quiet";
      const modeUntil = deferredByMode ? new Date(now.getTime() + 5 * 60000) : now;
      const runAt = quietUntil && quietUntil > modeUntil ? quietUntil : modeUntil;
      const targets = await subscriptions().find({ ownerId: item.ownerId, createdAt: { $lte: item.createdAt } }).toArray();
      for (const target of targets) {
        await deliveries().updateOne({ ownerId: item.ownerId, notificationId: item._id, subscriptionId: target._id },
          { $setOnInsert: { _id: new ObjectId(), ownerId: item.ownerId, notificationId: item._id, subscriptionId: target._id,
            status: "queued", runAt, leaseUntil: null, deferredByMode, attempts: 0, lastErrorCode: null,
            createdAt: now, updatedAt: now, schemaVersion: 1 } }, { upsert: true });
      }
    }
  }
  // Set this last so a crash during enqueue safely repeats the work.
  await notificationCollection().updateOne({ _id: item._id, ownerId: item.ownerId, pushQueuedAt: { $exists: false } },
    { $set: { pushQueuedAt: now } });
  return true;
}

function notificationUrl(item: NotificationDocument, locale: string) {
  const known: Record<string, string> = { goal: "goals", task: "tasks", book: "library", note: "notes", bookmark: "bookmarks" };
  const route = item.sourceType && known[item.sourceType];
  return route && item.sourceId ? `/${locale}/${route}/${item.sourceId.toHexString()}` : `/${locale}/notifications`;
}

export async function processOnePushDelivery(now = new Date()): Promise<boolean> {
  const item = await deliveries().findOneAndUpdate({ $or: [
    { status: "queued", runAt: { $lte: now } }, { status: "leased", leaseUntil: { $lte: now } }] },
    { $set: { status: "leased", leaseUntil: new Date(now.getTime() + 30000), updatedAt: now }, $inc: { attempts: 1 } },
    { sort: { runAt: 1 }, returnDocument: "after" });
  if (!item) return false;
  try {
    const [target, notice, prefs, user] = await Promise.all([
      subscriptions().findOne({ _id: item.subscriptionId, ownerId: item.ownerId }),
      notificationCollection().findOne({ _id: item.notificationId, ownerId: item.ownerId }),
      notificationPreferences(item.ownerId),
      getDb().collection<{ _id: ObjectId | string; deletedAt?: Date }>("user").findOne({
        _id: { $in: ObjectId.isValid(item.ownerId) ? [item.ownerId, new ObjectId(item.ownerId)] : [item.ownerId] },
        deletedAt: { $exists: false } }),
    ]);
    if (!target || !notice || !user || !prefs.pushEnabled || !prefs.channels[category(notice.kind)] || !vapidConfig()) {
      await deliveries().updateOne({ _id: item._id, status: "leased" }, { $set: { status: "dead", leaseUntil: null,
        lastErrorCode: "SUBSCRIPTION_OR_OWNER_UNAVAILABLE", updatedAt: new Date() } });
      return true;
    }
    const profile = await getPreferences(item.ownerId);
    if ((await activeMode(item.ownerId)).notificationPolicy === "quiet") {
      await deliveries().updateOne({ _id: item._id, status: "leased" }, { $set: { status: "queued",
        runAt: new Date(now.getTime() + 5 * 60000), leaseUntil: null, deferredByMode: true,
        updatedAt: new Date() }, $inc: { attempts: -1 } });
      return true;
    }
    const deferred = quietReleaseAt(now, prefs.quietStart, prefs.quietEnd, profile.timezone);
    if (deferred) {
      await deliveries().updateOne({ _id: item._id, status: "leased" }, { $set: { status: "queued", runAt: deferred,
        leaseUntil: null, deferredByMode: false, updatedAt: new Date() }, $inc: { attempts: -1 } });
      return true;
    }
    const payload = JSON.stringify({ title: prefs.hideSensitive ? "LifeOS" : notice.title,
      body: prefs.hideSensitive ? "You have a new notification." : notice.message,
      url: notificationUrl(notice, profile.locale), tag: notice.eventId });
    await deliveries().updateOne({ _id: item._id, status: "leased" }, { $set: { deferredByMode: false } });
    await webpush.sendNotification({ endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } }, payload,
      { TTL: 86400, urgency: "normal", timeout: 10000 });
    await deliveries().updateOne({ _id: item._id, status: "leased" }, { $set: { status: "done", leaseUntil: null,
      lastErrorCode: null, updatedAt: new Date() } });
  } catch (error) {
    const status = (error as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) await subscriptions().deleteOne({ _id: item.subscriptionId, ownerId: item.ownerId });
    const dead = status === 404 || status === 410 || item.attempts >= 5;
    await deliveries().updateOne({ _id: item._id, status: "leased" }, { $set: { status: dead ? "dead" : "queued",
      runAt: new Date(Date.now() + Math.min(300000, 1000 * 2 ** item.attempts)), leaseUntil: null,
      lastErrorCode: status ? `HTTP_${status}` : "PUSH_SEND_FAILED", updatedAt: new Date() } });
  }
  return true;
}
