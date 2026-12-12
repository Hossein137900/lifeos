import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/src/core/db/client";
import { withMutationReceipt } from "@/src/core/db/mutation";
import { localDate, dateMinusDays } from "@/src/core/time/local-date";
import { getPreferences, type Preferences } from "@/src/design/preferences";
import { modules } from "@/src/core/modules/registry";
import { marketProvider } from "@/src/modules/market/service";
import { defaultWeatherLocationId, savedLocations } from "@/src/modules/weather/service";
import { widgetIds, type WidgetId, type Widget } from "./widgets";
export { widgetIds } from "./widgets";
export type { WidgetId, WidgetSize, Widget } from "./widgets";

type Layout = { ownerId: string; widgets: Widget[]; createdAt: Date; updatedAt: Date;
  version: number; schemaVersion: number };
export const defaultWidgets: Widget[] = [
  { id: "today", size: "wide" }, { id: "next", size: "small" },
  { id: "habits", size: "small" }, { id: "budget", size: "small" },
];
const allowedModules = modules.filter((item) => item.route !== null).map((item) => item.id);
export const dashboardSchema = z.object({ widgets: z.array(z.object({ id: z.enum(widgetIds),
  size: z.enum(["small", "wide"]) })).max(widgetIds.length).refine((items) =>
  new Set(items.map((item) => item.id)).size === items.length, "DUPLICATE_WIDGET"),
  enabledModules: z.array(z.enum(allowedModules as [string, ...string[]])).max(25)
    .refine((items) => new Set(items).size === items.length, "DUPLICATE_MODULE"),
  expectedVersion: z.int().positive(), operationId: z.uuid() });
const widgetModule: Record<WidgetId, string> = { today: "F06", next: "F08", weather: "F17",
  market: "F13", budget: "F15", habits: "F10", reading: "F18" };

export async function dashboardConfig(ownerId: string) {
  const { activeMode } = await import("@/src/modules/modes/service");
  const [preferences, layout] = await Promise.all([getPreferences(ownerId),
    getDb().collection<Layout>("dashboardLayouts").findOne({ ownerId })]);
  const mode = await activeMode(ownerId);
  return { widgets: mode.id === "default" ? layout?.widgets ?? defaultWidgets : mode.widgets,
    mode: { id: mode.id, nameFa: mode.nameFa, nameEn: mode.nameEn, shortcuts: mode.shortcuts,
      notificationPolicy: mode.notificationPolicy }, version: layout?.version ?? 1,
    enabledModules: preferences.enabledModules, availableModules: modules.filter((item) => item.route !== null)
      .map(({ id, fa, en, route }) => ({ id, fa, en, route })) };
}
export async function saveDashboard(ownerId: string, raw: unknown) {
  const input = dashboardSchema.parse(raw);
  return withMutationReceipt(ownerId, input.operationId, "dashboard.save", async (session) => {
    const prefs = await getPreferences(ownerId);
    if (prefs.activeModeId !== "default") throw new Error("MODE_LAYOUT_READ_ONLY");
    const now = new Date();
    const layouts = getDb().collection<Layout>("dashboardLayouts");
    const current = await layouts.findOne({ ownerId }, { session });
    if ((current?.version ?? 1) !== input.expectedVersion) throw new Error("VERSION_CONFLICT");
    const nextVersion = input.expectedVersion + 1;
    if (current) {
      const changed = await layouts.updateOne({ ownerId, version: current.version },
        { $set: { widgets: input.widgets, updatedAt: now }, $inc: { version: 1 } }, { session });
      if (!changed.matchedCount) throw new Error("VERSION_CONFLICT");
    } else await layouts.insertOne({ ownerId, widgets: input.widgets, createdAt: now, updatedAt: now,
      version: nextVersion, schemaVersion: 1 }, { session });
    const preferences = getDb().collection<Preferences>("userPreferences");
    await preferences.updateOne({ ownerId }, { $set: { enabledModules: input.enabledModules,
      updatedAt: now }, $setOnInsert: { ownerId, locale: "fa", timezone: "Asia/Tehran",
      currencyDisplay: "IRT", activeThemeId: "obsidian", activeModeId: "default",
      createdAt: now, schemaVersion: 1 }, $inc: { version: 1 } }, { upsert: true, session });
    return { widgets: input.widgets, enabledModules: input.enabledModules, version: nextVersion };
  });
}

type WidgetResult = { status: "ready" | "empty" | "blocked"; lines: string[]; href: string;
  source?: { label: string; url: string } };
const result = (lines: string[], href: string, status: WidgetResult["status"] = lines.length ? "ready" : "empty"):
  WidgetResult => ({ lines, href, status });
export async function widgetData(ownerId: string, id: WidgetId): Promise<WidgetResult> {
  const prefs = await getPreferences(ownerId);
  if (!prefs.enabledModules.includes(widgetModule[id])) return result([], "", "blocked");
  const db = getDb();
  const today = localDate(new Date(), prefs.timezone);
  if (id === "today") {
    const items = await db.collection<{ title: string }>("tasks").find({ ownerId, status: "open",
      deletedAt: { $exists: false }, dueDate: { $lte: today } }).sort({ dueDate: 1, _id: 1 }).limit(5).toArray();
    return result(items.map((item) => item.title), "tasks");
  }
  if (id === "next") {
    const item = await db.collection<{ title: string; startDate: string; localTime: string | null }>("calendarEvents")
      .find({ ownerId, deletedAt: { $exists: false }, startDate: { $gte: today } })
      .sort({ startDate: 1, localTime: 1 }).limit(1).next();
    return result(item ? [`${item.startDate}${item.localTime ? ` ${item.localTime}` : ""} · ${item.title}`] : [], "calendar");
  }
  if (id === "weather") {
    const locations = await savedLocations(ownerId);
    const selectedId = await defaultWeatherLocationId(ownerId, locations);
    const loc = locations.find((item) => item.id === selectedId) ?? locations[0];
    const geohash = `${loc.latitude.toFixed(3)},${loc.longitude.toFixed(3)},${loc.timezone}`;
    const cache = await db.collection<{ payload: { current?: { temperature_2m?: number } }; fetchedAt: Date }>("weatherCache")
      .findOne({ provider: "open-meteo", geohash, units: "weather" });
    const temp = cache?.payload.current?.temperature_2m;
    return temp === undefined ? result([], "weather", "blocked") : result([`${loc.name}: ${temp} °C`], "weather");
  }
  if (id === "market") {
    const quote = await db.collection<{ symbol: string; value: { toString(): string }; unit: string;
      sourceTimestamp: Date; providerStatus: "live" | "stale" }>("quoteCache")
      .findOne({ provider: marketProvider().id, symbol: "usd" });
    if (!quote || quote.providerStatus !== "live" ||
      Date.now() - quote.sourceTimestamp.getTime() > 15 * 60000) return result([], "market");
    const provider = marketProvider().id;
    return { ...result([`USD · ${quote.value.toString()} ${quote.unit} · ${quote.sourceTimestamp.toISOString()}`], "market"),
      source: provider === "nerkhara" ? { label: "NerkhAra", url: "https://nerkhara.com" }
        : { label: "Arzhaam", url: "https://arzhaam.ir/docs" } };
  }
  if (id === "budget") {
    const budgets = await db.collection<{ category: string; currency: string; limit: { toString(): string } }>("budgets")
      .find({ ownerId, periodStart: { $lte: today }, periodEnd: { $gte: today }, deletedAt: { $exists: false } })
      .sort({ createdAt: -1 }).limit(3).toArray();
    return result(budgets.map((item) => `${item.category}: ${item.limit.toString()} ${item.currency}`), "finance");
  }
  if (id === "habits") {
    const habits = await db.collection<{ _id: ObjectId; title: string }>("habits")
      .find({ ownerId, deletedAt: { $exists: false }, paused: { $ne: true } }).limit(5).toArray();
    const entries = await db.collection<{ habitId: ObjectId; count: number }>("habitEntries")
      .find({ ownerId, occurrenceDate: today, habitId: { $in: habits.map((item) => item._id) } }).toArray();
    return result(habits.map((item) => `${entries.some((entry) => entry.habitId.equals(item._id) && entry.count > 0) ? "✓" : "○"} ${item.title}`), "habits");
  }
  const book = await db.collection<{ title: string; currentPage: number }>("books")
    .find({ ownerId, deletedAt: { $exists: false } }).sort({ updatedAt: -1 }).limit(1).next();
  return result(book ? [`${book.title} · ${book.currentPage ?? 1}`] : [], "library");
}

export async function dashboardSummary(ownerId: string) {
  const prefs = await getPreferences(ownerId);
  const today = localDate(new Date(), prefs.timezone);
  const weekEnd = dateMinusDays(today, -7);
  const [todayTasks, weekTasks, weekEvents] = await Promise.all([
    getDb().collection("tasks").countDocuments({ ownerId, status: "open", dueDate: { $lte: today },
      deletedAt: { $exists: false } }),
    getDb().collection("tasks").countDocuments({ ownerId, dueDate: { $gte: today, $lt: weekEnd },
      deletedAt: { $exists: false } }),
    getDb().collection("calendarEvents").countDocuments({ ownerId, startDate: { $gte: today, $lt: weekEnd },
      deletedAt: { $exists: false } }),
  ]);
  return { todayTasks, weekTasks, weekEvents, today };
}
